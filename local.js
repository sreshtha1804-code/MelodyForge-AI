// Same interface as the Flask service. Static deployments never send MIDI off-device.
const Local = (() => {
  const cfg = configData,
    pieces = {},
    models = { ...starterModels },
    cache = new Map();
  let job = { status: "idle", history: [] },
    db;
  async function open() {
    await tf.setBackend("cpu");
    await tf.ready();
    try {
      db = await new Promise((ok, no) => {
        const req = indexedDB.open("MelodyForge1", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("data");
        req.onsuccess = () => ok(req.result);
        req.onerror = no;
      });
    } catch {
      toast("Storage unavailable. Changes last until you close this page.");
    }
    for (const g in examples) {
      pieces[g] = examples[g].map((b) =>
        parsePiece(Uint8Array.from(atob(b), (c) => c.charCodeAt(0))),
      );
      pieces[g].push(...((await read("extra" + g)) || []));
      models[g] = (await read("model" + g)) || models[g];
    }
  }
  function read(k) {
    if (cache.has(k) || !db) return cache.get(k);
    return new Promise((ok, no) => {
      const r = db.transaction("data").objectStore("data").get(k);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
  }
  async function write(k, v) {
    if (db)
      await new Promise((ok, no) => {
        const tx = db.transaction("data", "readwrite"),
          store = tx.objectStore("data");
        if (v) store.put(v, k);
        else store.delete(k);
        tx.oncomplete = ok;
        tx.onabort = () =>
          no(Error("Could not save. Check browser storage space."));
      });
    if (!db) cache.set(k, v);
  }
  const busy = () => ["running", "stopping"].includes(job.status);
  function status() {
    return {
      job,
      genres: Object.entries(cfg.genres).map(([genre, label]) => {
        const files = pieces[genre],
          { weights, ...checkpoint } = models[genre];
        return {
          genre,
          label,
          state: "ready",
          files_on_disk: files.length,
          checkpoint,
          prepared: {
            files_used: files.length,
            files_skipped: 0,
            total_tokens: files.reduce((n, p) => n + p.intervals.length, 0),
          },
          message:
            files.length === checkpoint.dataset.files
              ? "Ready to generate or retrain."
              : "New MIDI available. Train to update this model.",
        };
      }),
    };
  }
  async function train(g, params) {
    const p = Object.fromEntries(
      Object.keys(cfg.train_defaults).map((k) => [k, +params[k]]),
    );
    job = {
      genre: g,
      status: "running",
      kind: "train",
      epoch: 0,
      epochs: p.epochs,
      message: "Preparing intervals…",
      history: [],
      device: "TensorFlow.js CPU",
    };
    try {
      await new Promise((r) => setTimeout(r, 100));
      const m = await fitGenre(
        pieces[g],
        p,
        (row) => {
          Object.assign(job, row, {
            message: "Epoch " + row.epoch + " of " + p.epochs,
          });
          renderStudio();
        },
        () => job.status === "stopping",
      );
      if (job.status === "stopping") {
        Object.assign(job, {
          status: "stopped",
          message: "Training stopped. Previous model retained.",
        });
        return;
      }
      await write("model" + g, m);
      models[g] = m;
      Object.assign(job, {
        status: "completed",
        message: "Training complete. Best epoch " + m.best_epoch + ".",
      });
    } catch (e) {
      Object.assign(job, { status: "failed", message: e.message });
    } finally {
      pollStatus();
    }
  }
  async function upload(fd) {
    const g = fd.get("genre"),
      results = [],
      extra = pieces[g].slice(examples[g].length);
    for (const f of fd.getAll("files")) {
      try {
        if (!/\.midi?$/i.test(f.name) || f.size > 5242880)
          throw Error("Choose a MIDI file up to 5 MB.");
        if (extra.length >= 100)
          throw Error("100 personal files per genre maximum.");
        const p = parsePiece(await f.arrayBuffer());
        extra.push(p);
        results.push({
          accepted: true,
          name: f.name,
          notes: p.notes.length,
          seconds: p.seconds,
        });
      } catch (e) {
        results.push({ accepted: false, name: f.name, reason: e.message });
      }
    }
    await write("extra" + g, extra);
    pieces[g] = pieces[g].slice(0, examples[g].length).concat(extra);
    const accepted = results.filter((r) => r.accepted).length;
    return { results, accepted, rejected: results.length - accepted };
  }
  async function compose(params, parent) {
    const { genre: g, instrument, bpm, duration, temperature } = params,
      ck = models[g];
    const m = network(ck.seq_len, ck.architecture.hidden_dim);
    const notes = parent ? parent.notes.slice() : [],
      start = parent?.beats || 0,
      beats = start + cfg.durations[duration];
    if (beats > 512) throw Error("Maximum length is 512 beats.");
    try {
      tf.tidy(() =>
        m.setWeights(ck.weights.map((w) => tf.tensor(w.data, w.shape))),
      );
      // Sample learned intervals with a tonal prior from a reference MIDI phrase.
      const pool = pieces[g]
        .slice(0, ck.dataset.files)
        .filter((p) => p.intervals.length >= ck.seq_len);
      const ref = pool[Math.floor(Math.random() * pool.length)];
      const context = ref.intervals.slice(-ck.seq_len);
      let pitch = ref.melody[0].pitch;
      if (parent) {
        const tail = notes
          .filter((n, i) => !i || notes[i - 1].start !== n.start)
          .slice(-ck.seq_len - 1);
        tail
          .slice(1)
          .forEach((n, i) =>
            context.push((120 + n.pitch - tail[i].pitch) % 12),
          );
        pitch = tail.at(-1).pitch;
      }
      const span = Math.max(
        4,
        Math.ceil((ref.melody.at(-1).start + 0.01) / 4) * 4,
      );
      for (let base = start; base < beats; base += span) {
        for (const n of ref.melody) {
          const t = base + n.start - ref.melody[0].start;
          if (t >= beats) break;
          const prob = tf.tidy(() =>
            Array.from(
              m
                .predict(
                  tf.tensor2d([context.slice(-ck.seq_len)], undefined, "int32"),
                )
                .dataSync(),
            ),
          );
          const target = Math.min(84, Math.max(48, n.pitch));
          const candidates = prob.map((v, i) => {
            const delta = ((pitch + i - target + 126) % 12) - 6;
            return {
              value: target + delta,
              weight: Math.pow(
                v *
                  ([0, 3, 4, 5, 7, 8, 9].includes((delta + 12) % 12)
                    ? 1
                    : 0.08) *
                  Math.exp(-Math.abs(delta) * 0.35),
                1 / temperature,
              ),
            };
          });
          let r = Math.random() * candidates.reduce((s, c) => s + c.weight, 0);
          const next =
            candidates.find((c) => (r -= c.weight) <= 0) || candidates[0];
          context.push((120 + next.value - pitch) % 12);
          pitch = next.value;
          notes.push({
            pitch,
            start: t,
            duration: Math.min(n.duration, beats - t, 4),
            velocity: n.velocity,
          });
          if (notes.length % 32 === 0)
            await new Promise((r) => setTimeout(r, 0));
          if (notes.length > 4096)
            throw Error("Piece too dense. Select a shorter length.");
        }
      }
    } finally {
      m.dispose();
    }
    const id = Array.from(crypto.getRandomValues(new Uint32Array(3))).join("-");
    const composition = {
      id,
      name: cfg.genres[g] + " · " + id.slice(0, 5),
      genre: g,
      genre_label: cfg.genres[g],
      instrument,
      instrument_label: cfg.instruments[instrument],
      bpm,
      temperature,
      notes,
      beats,
      parent_id: parent?.id,
      created_at: new Date().toISOString(),
      duration_seconds: (beats * 60) / bpm,
      note_count: notes.length,
    };
    await write(id, composition);
    return { composition };
  }
  let ready;
  async function request(path, { body, method } = {}) {
    await (ready ??= open());
    if (path === "/api/config") return cfg;
    if (path === "/api/model/status") return status();
    if (path.endsWith("/stop")) {
      if (busy()) job.status = "stopping";
      return;
    }
    if (path.startsWith("/api/music/")) {
      if (path.endsWith("/generate")) return compose(body);
      const id = path.split("/")[3],
        composition = await read(id);
      if (method === "DELETE") return write(id, null);
      if (!composition) throw Error("Composition unavailable in this browser.");
      if (path.endsWith("/continue"))
        return compose({ ...composition, ...body }, composition);
      if (path.endsWith("/metadata")) return { composition };
      if (path.endsWith("/export"))
        return {
          blob: new Blob([JSON.stringify(composition, null, 2)], {
            type: "application/json",
          }),
        };
      const q = new URLSearchParams(path.split("?")[1]),
        midi = new Midi(),
        track = midi.addTrack();
      midi.header.setTempo(+(q.get("bpm") || composition.bpm));
      track.instrument.number =
        cfg.programs[q.get("instrument") || composition.instrument];
      for (const n of composition.notes)
        track.addNote({
          midi: n.pitch,
          ticks: Math.round(n.start * midi.header.ppq),
          durationTicks: Math.max(1, Math.round(n.duration * midi.header.ppq)),
          velocity: n.velocity / 127,
        });
      return { blob: new Blob([midi.toArray()], { type: "audio/midi" }) };
    }
    if (busy()) throw Error("Wait for the current job to finish.");
    if (path.endsWith("/upload")) return upload(body);
    if (path.endsWith("/prepare")) {
      const g = body.genre;
      for (const p of pieces[g])
        p.intervals = p.melody
          .slice(1)
          .map((n, i) => (120 + n.pitch - p.melody[i].pitch) % 12);
      job = {
        genre: g,
        kind: "prepare",
        status: "completed",
        history: [],
        message: pieces[g].length + " MIDI files prepared.",
      };
      return;
    }
    if (path.endsWith("/train")) return void train(body.genre, body.params);
    throw Error("Unknown action");
  }
  return { request };
})();
