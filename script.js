/* MelodyForge AI – frontend. Plain JavaScript, no build step. */
"use strict";

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem(k);
      return v === null ? d : v;
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* storage unavailable */
    }
  },
};
const localMode = !document.documentElement.hasAttribute("data-server");
const S = {
  cfg: null,
  genres: [],
  job: null,
  api: store.get("mf.api", "") || "",
  genre: null,
  dsGenre: "classical",
  generating: false,
  connected: false,
  comp: null,
  notes: [],
  duration: 0,
  lastParams: null,
  prevJobStatus: null,
  lastStatusKey: "",
  wavEngine: store.get("mf.wav", "browser"),
  volume: Number(store.get("mf.vol", "80")),
};
const HISTORY_KEY = localMode ? "mf.local.history" : "melodyforge.history";
const STATE_BADGE = {
  ready: ["Model ready", "ready"],
  training: ["Training…", "work"],
  preparing: ["Preparing…", "work"],
  model_not_trained: ["Not trained", ""],
  dataset_not_prepared: ["Not prepared", ""],
  no_data: ["No data", ""],
  checkpoint_error: ["Checkpoint error", "err"],
};

/* ------------------------------------------------------------- helpers */
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove("show"), 3800);
}
function url(path) {
  return (S.api || "").replace(/\/+$/, "") + path;
}
async function api(path, opts = {}) {
  if (localMode) return Local.request(path, opts);
  const init = { method: opts.method || "GET", headers: {} };
  if (opts.body instanceof FormData) init.body = opts.body;
  else if (opts.body !== undefined) {
    init.body = JSON.stringify(opts.body);
    init.headers["Content-Type"] = "application/json";
  }
  let res;
  try {
    res = await fetch(url(path), init);
  } catch {
    throw new Error(
      "Cannot reach the backend. Is it running? (python backend/app.py)",
    );
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const e = new Error(
      (data && data.error) || `Request failed (${res.status})`,
    );
    e.status = res.status;
    e.data = data;
    throw e;
  }
  return data;
}
async function fetchBlob(path, opts = {}) {
  if (localMode) return Local.request(path, opts);
  const init = { method: opts.method || "GET", headers: {} };
  if (opts.body !== undefined) {
    init.body = JSON.stringify(opts.body);
    init.headers["Content-Type"] = "application/json";
  }
  let res;
  try {
    res = await fetch(url(path), init);
  } catch {
    throw new Error("Cannot reach the backend.");
  }
  if (!res.ok) {
    let m = `Request failed (${res.status})`;
    try {
      m = (await res.json()).error || m;
    } catch {
      /* */
    }
    throw new Error(m);
  }
  return { blob: await res.blob(), engine: res.headers.get("X-Render-Engine") };
}
function saveBlob(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const fmtTime = (s) => {
  s = Math.max(0, s || 0);
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
};
const cssVar = (n) =>
  getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const num = (v, d = 4) =>
  v === null || v === undefined ? "–" : Number(v).toFixed(d);
const currentBpm = () => Number($("bpm").value);
const currentInstrument = () => $("instrument").value;
const currentDuration = () =>
  document.querySelector('input[name="dur"]:checked').value;

/* ---------------------------------------------------------- theme / UI */
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  store.set("mf.theme", t);
  frame.idleDrawn = false;
  drawRoll();
}
$("themeToggle").onclick = () =>
  applyTheme(
    document.documentElement.dataset.theme === "dark" ? "light" : "dark",
  );

$("menuBtn").onclick = () => {
  const o = $("navLinks").classList.toggle("open");
  $("menuBtn").setAttribute("aria-expanded", o);
};
$("navLinks").addEventListener("click", () =>
  $("navLinks").classList.remove("open"),
);

/* ------------------------------------------------------------ init UI */
async function init() {
  $("setApi").value = S.api;
  $("setWav").value = S.wavEngine;
  $("setVol").value = S.volume;
  $("volOut").textContent = S.volume + "%";
  S.cfg = configData;
  buildControls();
  $("mode").textContent = localMode
    ? "Browser · TensorFlow.js"
    : "Server · PyTorch";
  if (localMode) {
    for (const id of ["setApi", "setWav", "dsNormalize", "trGpu"])
      $(id).closest("label").hidden = true;
    S.wavEngine = "browser";
    $("setWav").value = "browser";
    $("dsInfo").textContent =
      "14 examples per genre are already prepared. Add optional MIDI files here. Files and retrained models stay in this browser.";
    $("historyLead").textContent =
      "Your compositions are saved in this browser. Export them before clearing site data.";
    $("method").textContent =
      "The browser LSTM predicts pitch intervals from the top note at each onset. It samples new pitches using a reference piece for timing, dynamics and tonal guidance. Two examples per genre are held out for validation.";
    $("method")
      .parentElement.parentElement.querySelectorAll("p")
      .forEach(
        (el) =>
          (el.textContent = el.textContent.replace(
            ", or on the server if you pick that in Settings",
            "",
          )),
      );
    for (const [id, min, max] of [
      ["trSeq", 2, 32],
      ["trHidden", 8, 96],
    ]) {
      $(id).min = min;
      $(id).max = max;
    }
  }
  try {
    S.cfg = await api("/api/config");
  } catch (e) {
    setConnected(false);
    $("genBanner").textContent = e.message;
    toast(e.message);
    if (!localMode) {
      S.cfg = null;
      pollStatus();
    }
    return;
  }
  if (!localMode && S.cfg) buildControls();
  renderHistory();
  pollStatus();
}
function setConnected(ok) {
  S.connected = ok;
  $("apiDot").className = "api-dot " + (ok ? "ok" : "bad");
  $("apiDot").title = ok
    ? localMode
      ? "Browser ready"
      : "Backend connected"
    : "Backend not reachable";
}
function buildControls() {
  const { genres, instruments } = S.cfg;
  S.genres = Object.keys(genres);
  $("dsGenre").innerHTML = S.genres
    .map((g) => `<option value="${g}">${esc(genres[g])}</option>`)
    .join("");
  $("instrument").innerHTML = Object.entries(instruments)
    .map(([k, v]) => `<option value="${k}">${esc(v)}</option>`)
    .join("");
  $("modelSelect").innerHTML = $("dsGenre").innerHTML.replaceAll(
    "</option>",
    " LSTM</option>",
  );
  $("maxMb").textContent = S.cfg.max_upload_file_mb;
  const b = S.cfg.bpm;
  $("bpm").min = b.min;
  $("bpm").max = b.max;
  $("bpm").value = b.default;
  $("bpmOut").textContent = b.default + " BPM";
  const t = S.cfg.temperature;
  $("temp").min = t.min;
  $("temp").max = t.max;
  $("temp").value = t.default;
  const d = S.cfg.train_defaults;
  $("trEpochs").value = d.epochs;
  $("trBatch").value = d.batch_size;
  $("trSeq").value = d.seq_len;
  $("trHidden").value = d.hidden_dim;
  updateDurHint();
}
function updateDurHint() {
  if (!S.cfg) return;
  const bpm = currentBpm();
  const d = S.cfg.durations;
  $("durHint").textContent = Object.entries(d)
    .map(
      ([k, beats]) =>
        `${k[0].toUpperCase() + k.slice(1)} ≈ ${fmtTime((beats * 60) / bpm)}`,
    )
    .join(" · ");
}
function selectGenre(g) {
  frame.idleDrawn = false;
  S.dsGenre = g;
  $("modelSelect").value = $("dsGenre").value = g;
  S.genre = g;
  renderStudio();
  renderGenerate();
}
$("modelSelect").onchange = $("dsGenre").onchange = (e) =>
  selectGenre(e.target.value);
$("bpm").oninput = () => {
  $("bpmOut").textContent = currentBpm() + " BPM";
  updateDurHint();
};
$("bpm").onchange = () => {
  if (S.comp) loadComposition(S.comp, { keepControls: true });
};
$("temp").oninput = () => {
  $("tempOut").textContent = Number($("temp").value).toFixed(2);
};
$("instrument").onchange = () => {
  rebuildInstrument();
  if (S.comp) updateMeta();
};
$("setVol").oninput = () => {
  $("volOut").textContent = $("setVol").value + "%";
  setMasterVolume(Number($("setVol").value));
};
$("btnSaveSettings").onclick = () => {
  const oldApi = S.api;
  S.api = $("setApi").value.trim();
  S.wavEngine = $("setWav").value;
  S.volume = Number($("setVol").value);
  store.set("mf.api", S.api);
  store.set("mf.wav", S.wavEngine);
  store.set("mf.vol", String(S.volume));
  toast("Settings saved");
  if (!localMode && S.api !== oldApi) location.reload();
};
$("btnClearHistory").onclick = () => {
  store.set(HISTORY_KEY, "[]");
  renderHistory();
  toast("History list cleared (saved pieces are retained)");
};

/* ------------------------------------------------------ status polling */
async function pollStatus() {
  let delay = 6000;
  try {
    const s = await api("/api/model/status");
    setConnected(true);
    S.statuses = s.genres;
    S.job = s.job;
    if (!S.cfg) {
      try {
        S.cfg = await api("/api/config");
        buildControls();
      } catch {
        /* retry next poll */
      }
    }
    const running = s.job.status === "running" || s.job.status === "stopping";
    delay = running ? 1200 : 6000;
    if (S.prevJobStatus && S.prevJobStatus !== s.job.status && !running) {
      toast(
        s.job.status === "failed"
          ? "Job failed: " + s.job.message
          : s.job.message,
      );
    }
    S.prevJobStatus = s.job.status;
    renderStudio();
    renderGenerate();
  } catch (e) {
    setConnected(false);
    S.statuses = null;
    renderGenerate(e.message);
    delay = 4000;
  }
  clearTimeout(pollStatus.h);
  pollStatus.h = setTimeout(pollStatus, delay);
}
const statusOf = (g) => (S.statuses || []).find((x) => x.genre === g);

/* ------------------------------------------------------------- studio */
function renderStudio() {
  if (!S.statuses) return;
  const key = JSON.stringify([S.statuses, S.job, S.dsGenre]);
  if (key === S.lastStatusKey) return;
  S.lastStatusKey = key;
  $("genreGrid").innerHTML = S.statuses
    .map((g) => {
      const [label, cls] = STATE_BADGE[g.state] || [g.state, ""];
      let small = `${g.files_on_disk} MIDI file(s)`;
      if (g.checkpoint) small += ` · val loss ${num(g.checkpoint.val_loss)}`;
      else if (g.prepared) small += ` · ${g.prepared.total_tokens} events`;
      return `<button class="genre-card ${g.genre === S.dsGenre ? "sel" : ""}" data-g="${g.genre}">
      <strong>${esc(g.label)}</strong><span class="badge ${cls}">${label}</span><small>${esc(small)}</small></button>`;
    })
    .join("");
  $("genreGrid")
    .querySelectorAll(".genre-card")
    .forEach(
      (b) =>
        (b.onclick = () => {
          selectGenre(b.dataset.g);
        }),
    );
  $("modelSelect").value = $("dsGenre").value = S.dsGenre;
  const gs = statusOf(S.dsGenre),
    job = S.job,
    busy = job.status === "running" || job.status === "stopping";
  $("btnPrepare").disabled = busy;
  $("btnTrain").disabled = busy;
  $("btnUpload").disabled = busy;
  $("btnStop").disabled = !busy || job.status === "stopping";
  $("jobStatus").textContent =
    busy || (job.kind && job.genre === S.dsGenre)
      ? `[${job.kind || "job"} · ${job.genre || ""}] ${job.message}`
      : gs
        ? gs.message
        : job.message;
  let pct = 0;
  if (job.genre !== S.dsGenre && !busy) pct = 0;
  else if (job.status === "completed") pct = 100;
  else if (job.kind === "train" && job.epochs)
    pct = (job.epoch / job.epochs) * 100;
  else if (job.kind === "prepare" && job.progress && job.progress.total)
    pct = (job.progress.done / job.progress.total) * 100;
  $("jobBar").style.width = pct + "%";
  const ck = gs && gs.checkpoint,
    pr = gs && gs.prepared,
    ds = job.genre === S.dsGenre ? job.dataset : null;
  const arch =
    (job.genre === S.dsGenre && job.architecture) || (ck && ck.architecture);
  const rows = [
    ["Job", job.kind ? `${job.kind} – ${job.status}` : "idle"],
    [
      "Epoch",
      job.kind === "train" && job.genre === S.dsGenre
        ? `${job.epoch} / ${job.epochs}`
        : ck
          ? `best ${ck.best_epoch} of ${ck.epochs_requested}`
          : "–",
    ],
    [
      "Training loss",
      job.kind === "train" && job.genre === S.dsGenre
        ? num(job.train_loss)
        : ck
          ? num(ck.train_loss)
          : "–",
    ],
    [
      "Validation loss",
      job.kind === "train" && job.genre === S.dsGenre
        ? num(job.val_loss)
        : ck
          ? num(ck.val_loss)
          : "–",
    ],
    [
      "MIDI files processed",
      pr
        ? `${pr.files_used} used, ${pr.files_skipped} skipped`
        : "not prepared",
    ],
    ["Dataset size", pr ? `${pr.total_tokens} events` : "–"],
    [
      "Training sequences",
      ds && ds.train_windows
        ? `${ds.train_windows} train / ${ds.val_windows} val`
        : ck && ck.dataset && ck.dataset.train_windows
          ? `${ck.dataset.train_windows} train / ${ck.dataset.val_windows} val`
          : "–",
    ],
    [
      "Architecture",
      arch
        ? `Embedding ${arch.embed_dim} → LSTM ${arch.hidden_dim} ×${arch.num_layers} → Linear ${arch.vocab_size} (${arch.parameters.toLocaleString()} params)`
        : "–",
    ],
    [
      "Device",
      (job.genre === S.dsGenre && job.device) || (ck && ck.device) || "–",
    ],
    [
      "Checkpoint",
      ck
        ? `saved · ${ck.size_kb} KB · ${ck.trained_at}`
        : "none for this genre",
    ],
  ];
  $("trainStats").innerHTML = rows
    .map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`)
    .join("");
  const hist =
    job.genre === S.dsGenre && job.history.length
      ? job.history
      : ck
        ? ck.history
        : [];
  updateChart(hist || []);
}
let chart = null;
function updateChart(hist) {
  if (typeof Chart === "undefined") return;
  const labels = hist.map((h) => h.epoch),
    tr = hist.map((h) => h.train_loss),
    va = hist.map((h) => h.val_loss);
  if (!chart) {
    chart = new Chart($("lossChart"), {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: "Training loss",
            data: tr,
            borderColor: "#8b5cf6",
            tension: 0.25,
          },
          {
            label: "Validation loss",
            data: va,
            borderColor: "#38bdf8",
            tension: 0.25,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        scales: {
          x: { title: { display: true, text: "Epoch" } },
          y: { title: { display: true, text: "Cross-entropy loss" } },
        },
      },
    });
  } else {
    chart.data.labels = labels;
    chart.data.datasets[0].data = tr;
    chart.data.datasets[1].data = va;
    chart.update();
  }
}

$("btnUpload").onclick = async () => {
  const files = $("dsFiles").files;
  if (!files.length) return toast("Choose one or more MIDI files first");
  const fd = new FormData();
  fd.append("genre", $("dsGenre").value);
  for (const f of files) fd.append("files", f);
  $("btnUpload").disabled = true;
  try {
    const r = await api("/api/dataset/upload", {
      method: "POST",
      body: fd,
    }).catch((e) => {
      if (e.data && e.data.results) return e.data;
      throw e;
    });
    $("uploadResults").innerHTML = r.results
      .map(
        (x) =>
          `<li class="${x.accepted ? "yes" : "no"}">${x.accepted ? "✓" : "✗"} ${esc(x.name)} – ${x.accepted ? `${x.notes} notes, ${x.seconds}s` : esc(x.reason)}</li>`,
      )
      .join("");
    toast(`${r.accepted} accepted, ${r.rejected} rejected`);
    $("dsFiles").value = "";
    S.lastStatusKey = "";
    pollStatus();
  } catch (e) {
    toast(e.message);
  }
  $("btnUpload").disabled = false;
};
$("btnPrepare").onclick = async () => {
  try {
    await api("/api/dataset/prepare", {
      method: "POST",
      body: {
        genre: $("dsGenre").value,
        normalize_key: $("dsNormalize").checked,
      },
    });
    toast(localMode ? "Dataset prepared" : "Preparing dataset…");
    pollStatus();
  } catch (e) {
    toast(e.message);
  }
};
$("btnTrain").onclick = async () => {
  for (const field of document.querySelectorAll(
    "#trainPanel input[type=number]",
  )) {
    field.required = true;
    if (!field.reportValidity()) return;
  }
  const params = {
    epochs: $("trEpochs").value,
    batch_size: $("trBatch").value,
    seq_len: $("trSeq").value,
    hidden_dim: $("trHidden").value,
    use_gpu: $("trGpu").checked,
  };
  try {
    await api("/api/model/train", {
      method: "POST",
      body: { genre: $("dsGenre").value, params },
    });
    toast("Training started");
    pollStatus();
  } catch (e) {
    toast(e.message);
  }
};
$("btnStop").onclick = async () => {
  try {
    await api("/api/model/train/stop", { method: "POST" });
    pollStatus();
  } catch (e) {
    toast(e.message);
  }
};

/* ---------------------------------------------------------- generate UI */
function renderGenerate(offlineMsg) {
  const banner = $("genBanner");
  const setB = (cls, msg) => {
    banner.className = "banner " + cls;
    banner.textContent = msg;
  };
  if (!S.statuses) {
    setB(
      "bad",
      offlineMsg ||
        "Backend not reachable. Start it with: python backend/app.py",
    );
    $("btnGenerate").disabled = true;
    return;
  }
  const ready = S.statuses.filter((g) => g.state === "ready");
  const signature = JSON.stringify(S.statuses.map((g) => [g.genre, g.state]));
  if (signature !== S.chipKey)
    $("genreChips").innerHTML = S.statuses
      .map(
        (
          g,
        ) => `<label title="${esc(g.state === "ready" ? "Model ready" : g.message)}">
    <input type="radio" name="genre" value="${g.genre}" ${g.state === "ready" ? "" : "disabled"} ${g.genre === S.genre ? "checked" : ""}><span>${esc(g.label)}</span></label>`,
      )
      .join("");
  S.chipKey = signature;
  if (!S.genre || !ready.find((g) => g.genre === S.genre))
    S.genre = ready.length ? ready[0].genre : null;
  document.querySelectorAll('input[name="genre"]').forEach((r) => {
    r.checked = r.value === S.genre;
    r.onchange = () => {
      selectGenre(r.value);
    };
  });
  const g = S.genre && statusOf(S.genre);
  if (S.generating)
    setB("busy", "Generating… the LSTM is predicting events one by one.");
  else if (g)
    setB(
      "ok",
      `${g.label} model ready: best epoch ${g.checkpoint.best_epoch}, validation loss ${num(g.checkpoint.val_loss)}, trained on ${g.checkpoint.dataset ? g.checkpoint.dataset.files : "?"} file(s).`,
    );
  else if (S.job && S.job.status === "running")
    setB(
      "busy",
      `${S.job.kind === "train" ? "Training" : "Preparing"} ${S.job.genre}: ${S.job.message}`,
    );
  else {
    const any = S.statuses.find((x) => x.state === "model_not_trained")
      ? "Dataset prepared – train the model in the Studio section."
      : S.statuses.find((x) => x.state === "dataset_not_prepared")
        ? "MIDI files found – prepare the dataset, then train, in the Studio section."
        : "No trained model yet. Add MIDI files, prepare the dataset and train in the Studio section.";
    setB("warn", any);
  }
  $("btnGenerate").disabled = !g || S.generating;
  $("btnRegenerate").disabled = !g || S.generating || !S.lastParams;
}
async function generate(params) {
  if (S.generating) return;
  S.generating = true;
  renderGenerate();
  stopPlayback();
  try {
    const r = await api("/api/music/generate", {
      method: "POST",
      body: params,
    });
    S.lastParams = params;
    addHistory(r.composition);
    await loadComposition(r.composition);
    const c = r.composition;
    S.generating = false;
    renderGenerate();
    $("genBanner").className = "banner ok";
    $("genBanner").textContent =
      `Generated ${c.note_count} notes (${fmtTime(c.duration_seconds)}) with the ${c.genre_label} model. Press Play.`;
  } catch (e) {
    S.generating = false;
    renderGenerate();
    $("genBanner").className = "banner bad";
    $("genBanner").textContent = "Generation failed: " + e.message;
  }
}
const collectParams = () => ({
  genre: S.genre,
  instrument: currentInstrument(),
  bpm: currentBpm(),
  duration: currentDuration(),
  temperature: Number($("temp").value),
});
$("btnGenerate").onclick = () => generate(collectParams());
$("btnRegenerate").onclick = () => generate(collectParams());
$("btnContinue").onclick = async () => {
  if (!S.comp) return;
  await continueComposition(S.comp.id);
};
async function continueComposition(id) {
  if (S.generating) return;
  S.generating = true;
  renderGenerate();
  stopPlayback();
  try {
    const r = await api(`/api/music/${id}/continue`, {
      method: "POST",
      body: {
        duration: currentDuration(),
        temperature: Number($("temp").value),
        bpm: currentBpm(),
        instrument: currentInstrument(),
      },
    });
    addHistory(r.composition);
    await loadComposition(r.composition);
    S.generating = false;
    renderGenerate();
    $("genBanner").className = "banner ok";
    $("genBanner").textContent =
      `Continuation added: ${r.composition.note_count} notes, ${fmtTime(r.composition.duration_seconds)} total.`;
    location.hash = "#generate";
  } catch (e) {
    S.generating = false;
    renderGenerate();
    $("genBanner").className = "banner bad";
    $("genBanner").textContent = "Continuation failed: " + e.message;
  }
}

/* ------------------------------------------------------ audio engine */
const VOICES = {
  piano: {
    ctor: "Synth",
    vol: -6,
    opts: {
      oscillator: { type: "triangle" },
      envelope: { attack: 0.004, decay: 0.45, sustain: 0.12, release: 1.1 },
    },
  },
  grand_piano: {
    ctor: "FMSynth",
    vol: -9,
    opts: {
      harmonicity: 2,
      modulationIndex: 1.4,
      oscillator: { type: "sine" },
      envelope: { attack: 0.004, decay: 0.7, sustain: 0.1, release: 1.4 },
      modulation: { type: "triangle" },
      modulationEnvelope: {
        attack: 0.01,
        decay: 0.3,
        sustain: 0.1,
        release: 0.5,
      },
    },
  },
  strings: {
    ctor: "Synth",
    vol: -12,
    opts: {
      oscillator: { type: "fatsawtooth", count: 3, spread: 18 },
      envelope: { attack: 0.35, decay: 0.3, sustain: 0.8, release: 1.2 },
    },
  },
  violin: {
    ctor: "Synth",
    vol: -12,
    opts: {
      oscillator: { type: "sawtooth" },
      envelope: { attack: 0.1, decay: 0.2, sustain: 0.7, release: 0.5 },
    },
  },
  synth: {
    ctor: "Synth",
    vol: -12,
    opts: {
      oscillator: { type: "fatsquare", count: 2, spread: 12 },
      envelope: { attack: 0.02, decay: 0.2, sustain: 0.5, release: 0.4 },
    },
  },
  organ: {
    ctor: "Synth",
    vol: -10,
    opts: {
      oscillator: { type: "custom", partials: [1, 0.6, 0.4, 0.3, 0.2] },
      envelope: { attack: 0.02, decay: 0.05, sustain: 1, release: 0.15 },
    },
  },
  guitar: {
    ctor: "Synth",
    vol: -7,
    opts: {
      oscillator: { type: "triangle" },
      envelope: { attack: 0.002, decay: 0.5, sustain: 0, release: 0.4 },
    },
  },
  flute: {
    ctor: "Synth",
    vol: -7,
    opts: {
      oscillator: { type: "sine" },
      envelope: { attack: 0.08, decay: 0.1, sustain: 0.8, release: 0.3 },
    },
  },
};
const A = {
  inst: null,
  master: null,
  fft: null,
  wave: null,
  part: null,
  state: "idle",
  offset: 0,
  ready: false,
};
function makeInstrument(kind) {
  const v = VOICES[kind] || VOICES.piano;
  const synth = new Tone.PolySynth(Tone[v.ctor], v.opts);
  synth.maxPolyphony = 64;
  synth.volume.value = v.vol;
  const reverb = new Tone.FeedbackDelay({
    delayTime: 0.16,
    feedback: 0.2,
    wet: 0.1,
  });
  const limiter = new Tone.Limiter(-1);
  synth.chain(reverb, limiter);
  return { synth, out: limiter, nodes: [synth, reverb, limiter] };
}
const volToGain = (v) => (v <= 0 ? 0 : Math.pow(v / 100, 2));
function setMasterVolume(v) {
  if (A.master) A.master.gain.value = volToGain(v);
}
function ensureAudio() {
  if (A.ready) return;
  A.master = new Tone.Gain(volToGain(Number($("setVol").value)));
  A.fft = new Tone.Analyser("fft", 128);
  A.wave = new Tone.Analyser("waveform", 512);
  A.master.connect(A.fft);
  A.master.connect(A.wave);
  A.master.toDestination();
  A.ready = true;
  rebuildInstrument();
}
function rebuildInstrument() {
  if (!A.ready) return;
  const wasPlaying = A.state === "playing";
  if (A.state !== "idle") stopPlayback();
  if (A.inst) {
    A.inst.nodes.forEach((n) => n.dispose());
  }
  A.inst = makeInstrument(currentInstrument());
  A.inst.out.connect(A.master);
  void wasPlaying;
}
function setTransportButtons() {
  const has = S.notes.length > 0,
    st = A.state;
  $("btnPlay").disabled = !has || st === "playing";
  $("btnPause").disabled = st !== "playing";
  $("btnResume").disabled = st !== "paused";
  $("btnStopPlay").disabled = !has || st === "idle";
  $("seek").disabled = !has;
  for (const id of ["btnMidi", "btnWav", "btnInfo", "btnContinue"])
    $(id).disabled = !S.comp;
}
async function startPlayback() {
  if (!S.notes.length) return;
  try {
    await Tone.start();
  } catch {
    return toast("The browser blocked audio. Click Play again.");
  }
  ensureAudio();
  if (A.state === "paused") return resumePlayback();
  const startAt = A.offset >= S.duration ? 0 : A.offset;
  stopPlayback();
  const synth = A.inst.synth;
  A.part = new Tone.Part(
    (time, n) =>
      synth.triggerAttackRelease(
        n.name,
        Math.max(n.duration, 0.03),
        time,
        n.velocity,
      ),
    S.notes.map((n) => [n.time, n]),
  );
  A.part.start(0);
  Tone.Transport.start("+0.05", startAt);
  A.state = "playing";
  setTransportButtons();
  $("heroCaption").textContent = "Live spectrum of the audio you are hearing.";
}
function pausePlayback() {
  if (A.state !== "playing") return;
  Tone.Transport.pause();
  A.inst.synth.releaseAll();
  A.state = "paused";
  setTransportButtons();
}
function resumePlayback() {
  if (A.state !== "paused") return;
  Tone.Transport.start();
  A.state = "playing";
  setTransportButtons();
}
function stopPlayback() {
  if (typeof Tone !== "undefined" && A.ready) {
    Tone.Transport.stop();
    Tone.Transport.cancel();
    if (A.part) {
      A.part.dispose();
      A.part = null;
    }
    if (A.inst) A.inst.synth.releaseAll();
  }
  A.state = "idle";
  A.offset = 0;
  setTransportButtons();
}
$("btnPlay").onclick = startPlayback;
$("btnPause").onclick = pausePlayback;
$("btnResume").onclick = startPlayback;
$("btnStopPlay").onclick = stopPlayback;
function seekTo(sec) {
  sec = Math.min(Math.max(sec, 0), S.duration);
  if (A.state === "idle") A.offset = sec;
  else Tone.Transport.seconds = sec;
}
$("seek").oninput = () => seekTo(($("seek").value / 1000) * S.duration);
$("pianoRoll").onclick = (e) => {
  if (!S.notes.length) return;
  const r = e.target.getBoundingClientRect();
  seekTo(((e.clientX - r.left) / r.width) * S.duration);
};
document.addEventListener("keydown", (e) => {
  if (
    e.code === "Space" &&
    !/INPUT|SELECT|TEXTAREA|BUTTON/.test(document.activeElement.tagName) &&
    S.notes.length
  ) {
    e.preventDefault();
    A.state === "playing" ? pausePlayback() : startPlayback();
  }
});
const position = () => (A.state === "idle" ? A.offset : Tone.Transport.seconds);

/* -------------------------------------------------- composition loading */
function fallbackNotes(comp, bpm) {
  const sec = 60 / bpm;
  return comp.notes.map((n) => ({
    name: Tone.Frequency(n.pitch, "midi").toNote(),
    midi: n.pitch,
    time: n.start * sec,
    duration: n.duration * sec,
    velocity: n.velocity / 127,
  }));
}
async function loadComposition(comp, opts = {}) {
  stopPlayback();
  if (!opts.keepControls) {
    $("instrument").value = comp.instrument;
    $("bpm").value = comp.bpm;
    $("bpmOut").textContent = comp.bpm + " BPM";
    updateDurHint();
  }
  if (!comp.notes)
    comp = (await api(`/api/music/${comp.id}/metadata`)).composition;
  S.comp = comp;
  rebuildInstrument();
  if (!opts.keepControls) selectGenre(comp.genre);
  let notes = null;
  try {
    const { blob } = await fetchBlob(
      `/api/music/${comp.id}/midi?bpm=${currentBpm()}&instrument=${currentInstrument()}`,
    );
    if (typeof Midi !== "undefined") {
      const midi = new Midi(await blob.arrayBuffer());
      notes = midi.tracks
        .flatMap((t) => t.notes)
        .map((n) => ({
          name: n.name,
          midi: n.midi,
          time: n.time,
          duration: n.duration,
          velocity: n.velocity,
        }))
        .sort((a, b) => a.time - b.time);
    }
  } catch (e) {
    toast("Could not fetch the MIDI file: " + e.message);
  }
  S.notes =
    notes && notes.length
      ? notes
      : typeof Tone !== "undefined"
        ? fallbackNotes(comp, currentBpm())
        : [];
  S.duration = S.notes.reduce((m, n) => Math.max(m, n.time + n.duration), 0);
  $("nowPlaying").textContent = comp.name;
  updateMeta();
  $("timeLabel").textContent = `0:00 / ${fmtTime(S.duration)}`;
  $("seek").value = 0;
  S.rollDirty = true;
  setTransportButtons();
  drawRoll();
}
function updateMeta() {
  const comp = S.comp;
  $("nowMeta").textContent =
    `${comp.genre_label} · ${S.cfg.instruments[currentInstrument()]} · ${currentBpm()} BPM · ${S.notes.length} notes · temperature ${comp.temperature}${comp.parent_id ? " · continuation" : ""}`;
}

/* ----------------------------------------------------- piano roll + viz */
let rollCache = null;
function sizeCanvas(c) {
  const dpr = window.devicePixelRatio || 1,
    w = c.clientWidth,
    h = c.clientHeight;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  const ctx = c.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}
function drawRoll() {
  const c = $("pianoRoll"),
    { ctx, w, h } = sizeCanvas(c);
  ctx.clearRect(0, 0, w, h);
  if (!S.notes.length) {
    ctx.fillStyle = cssVar("--muted");
    ctx.font = "14px DM Sans, sans-serif";
    ctx.fillText(
      "The piano roll shows the notes of the generated piece.",
      16,
      h / 2,
    );
    rollCache = null;
    return;
  }
  const lo = Math.min(...S.notes.map((n) => n.midi)) - 2,
    hi = Math.max(...S.notes.map((n) => n.midi)) + 2,
    rows = hi - lo + 1;
  const rh = h / rows,
    tx = (t) => (t / S.duration) * w;
  for (let p = lo; p <= hi; p++) {
    const black = [1, 3, 6, 8, 10].includes(p % 12);
    ctx.fillStyle = black ? "rgba(128,134,190,.10)" : "rgba(128,134,190,.04)";
    ctx.fillRect(0, h - (p - lo + 1) * rh, w, rh);
    if (p % 12 === 0) {
      ctx.fillStyle = "rgba(128,134,190,.35)";
      ctx.fillRect(0, h - (p - lo + 1) * rh, w, 1);
    }
  }
  const beat = 60 / currentBpm();
  for (let b = 0; b * beat <= S.duration; b += 4) {
    ctx.fillStyle = "rgba(128,134,190,.25)";
    ctx.fillRect(tx(b * beat), 0, 1, h);
  }
  const c1 = cssVar("--violet"),
    c2 = cssVar("--blue");
  for (const n of S.notes) {
    ctx.globalAlpha = 0.45 + 0.55 * n.velocity;
    ctx.fillStyle = n.velocity > 0.6 ? c2 : c1;
    ctx.fillRect(
      tx(n.time),
      h - (n.midi - lo + 1) * rh + 0.5,
      Math.max(1.5, tx(n.duration) - 1),
      Math.max(1.5, rh - 1),
    );
  }
  ctx.globalAlpha = 1;
  rollCache = document.createElement("canvas");
  rollCache.width = c.width;
  rollCache.height = c.height;
  rollCache.getContext("2d").drawImage(c, 0, 0);
}
function drawBars(canvas, values, color) {
  const { ctx, w, h } = sizeCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  const n = values.length,
    bw = w / n;
  ctx.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const v = Math.max(0, Math.min(1, (values[i] + 100) / 80));
    const bh = Math.max(1, v * h);
    ctx.fillRect(i * bw + 1, h - bh, Math.max(1, bw - 2), bh);
  }
}
function frame() {
  requestAnimationFrame(frame);
  const playing = A.ready && A.state === "playing";
  if (S.notes.length && rollCache) {
    const c = $("pianoRoll"),
      ctx = c.getContext("2d"),
      dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(rollCache, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const pos = Math.min(position(), S.duration),
      x = (pos / S.duration) * c.clientWidth;
    ctx.fillStyle = cssVar("--text");
    ctx.fillRect(x, 0, 2, c.clientHeight);
    $("timeLabel").textContent = `${fmtTime(pos)} / ${fmtTime(S.duration)}`;
    if (!$("seek").matches(":active"))
      $("seek").value = S.duration ? (pos / S.duration) * 1000 : 0;
    if (playing && position() >= S.duration + 0.4) stopPlayback();
  }
  const hero = $("heroViz"),
    scope = $("scope");
  if (playing) {
    const f = A.fft.getValue();
    drawBars(hero, f, cssVar("--violet"));
    drawBars(scope, f, cssVar("--blue"));
    const wv = A.wave.getValue(),
      { ctx, w, h } = sizeCanvas(scope);
    ctx.strokeStyle = cssVar("--text");
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    wv.forEach((v, i) => {
      const x = (i / (wv.length - 1)) * w,
        y = h / 2 - v * h * 0.45;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.stroke();
    frame.idleDrawn = false;
  } else if (!frame.idleDrawn) {
    // silence is drawn as silence, not as a fake animation
    for (const c of [hero, scope]) {
      const { ctx, w, h } = sizeCanvas(c);
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = cssVar("--line");
      ctx.fillRect(0, h - 2, w, 2);
    }
    const sample = parsePiece(
      Uint8Array.from(atob(examples[S.dsGenre][0]), (c) => c.charCodeAt(0)),
    ).notes.filter((n) => n.start < 16);
    const { ctx, w, h } = sizeCanvas(hero),
      lo = Math.min(...sample.map((n) => n.pitch)),
      hi = Math.max(...sample.map((n) => n.pitch));
    for (let i = 0; i < 16; i++) {
      ctx.fillStyle = cssVar("--line");
      ctx.fillRect((i * w) / 16, 0, i % 4 === 0 ? 2 : 0.5, h);
    }
    for (const n of sample) {
      ctx.fillStyle = cssVar(n.pitch > (lo + hi) / 2 ? "--blue" : "--violet");
      ctx.fillRect(
        (w * n.start) / 16,
        8 + ((hi - n.pitch) * (h - 22)) / (hi - lo || 1),
        Math.max(3, (w * n.duration) / 16 - 1),
        5,
      );
    }
    $("heroCaption").textContent =
      configData.genres[S.dsGenre] + " training example · first 16 beats";
    frame.idleDrawn = true;
  }
}
window.addEventListener("resize", () => {
  frame.idleDrawn = false;
  drawRoll();
});

/* ----------------------------------------------------------- exports */
$("btnMidi").onclick = async () => {
  try {
    const { blob } = await fetchBlob(
      `/api/music/${S.comp.id}/midi?bpm=${currentBpm()}&instrument=${currentInstrument()}`,
    );
    saveBlob(blob, `melodyforge-${S.comp.id}.mid`);
    toast("MIDI downloaded");
  } catch (e) {
    toast(e.message);
  }
};
$("btnInfo").onclick = async () => {
  try {
    const { blob } = await fetchBlob(`/api/music/${S.comp.id}/export`, {
      method: "POST",
      body: { format: "json" },
    });
    saveBlob(blob, `melodyforge-${S.comp.id}.json`);
  } catch (e) {
    toast(e.message);
  }
};
function encodeWav(buf) {
  const ch = buf.numberOfChannels,
    len = buf.length,
    data = [];
  for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
  let peak = 0;
  for (const d of data)
    for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(d[i]));
  if (peak < 1e-4) throw new Error("The rendered audio is silent.");
  const gain = 0.9 / peak,
    bytes = len * ch * 2,
    ab = new ArrayBuffer(44 + bytes),
    v = new DataView(ab);
  const str = (o, s) =>
    [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + bytes, true);
  str(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, ch, true);
  v.setUint32(24, buf.sampleRate, true);
  v.setUint32(28, buf.sampleRate * ch * 2, true);
  v.setUint16(32, ch * 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, bytes, true);
  let o = 44;
  for (let i = 0; i < len; i++)
    for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, data[c][i] * gain));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  return new Blob([ab], { type: "audio/wav" });
}
async function renderWavBrowser() {
  const kind = currentInstrument(),
    notes = S.notes,
    vol = volToGain(S.volume);
  const rendered = await Tone.Offline(
    () => {
      const inst = makeInstrument(kind),
        g = new Tone.Gain(Math.max(vol, 0.3));
      inst.out.connect(g);
      g.toDestination();
      for (const n of notes)
        inst.synth.triggerAttackRelease(
          n.name,
          Math.max(n.duration, 0.03),
          n.time,
          n.velocity,
        );
    },
    S.duration + 3,
    2,
    44100,
  );
  return encodeWav(rendered.get());
}
$("btnWav").onclick = async () => {
  if (!S.comp) return;
  const btn = $("btnWav");
  btn.disabled = true;
  btn.textContent = "Rendering…";
  try {
    let blob,
      note = "";
    if (S.wavEngine === "server") {
      const r = await fetchBlob(`/api/music/${S.comp.id}/export`, {
        method: "POST",
        body: {
          format: "wav",
          bpm: currentBpm(),
          instrument: currentInstrument(),
        },
      });
      blob = r.blob;
      note = ` (server: ${r.engine})`;
    } else {
      await Tone.start();
      blob = await renderWavBrowser();
    }
    saveBlob(blob, `melodyforge-${S.comp.id}.wav`);
    toast("WAV exported" + note);
  } catch (e) {
    toast("WAV export failed: " + e.message);
  }
  btn.textContent = "Export WAV";
  setTransportButtons();
};

/* ------------------------------------------------------------ history */
function readHistory() {
  try {
    return JSON.parse(store.get(HISTORY_KEY, "[]"));
  } catch {
    return [];
  }
}
function addHistory(c) {
  const h = readHistory().filter((x) => x.id !== c.id);
  h.unshift({
    id: c.id,
    name: c.name,
    genre_label: c.genre_label,
    instrument_label: c.instrument_label,
    bpm: c.bpm,
    created_at: c.created_at,
    duration_seconds: c.duration_seconds,
    temperature: c.temperature,
    note_count: c.note_count,
  });
  store.set(HISTORY_KEY, JSON.stringify(h.slice(0, 100)));
  renderHistory();
}
function renderHistory() {
  const h = readHistory(),
    el = $("history");
  if (!h.length) {
    el.innerHTML = `<div class="empty">No compositions yet. Generate one and it will appear here.</div>`;
    return;
  }
  el.innerHTML = h
    .map(
      (c) => `<article class="hcard" data-id="${c.id}">
    <h4>${esc(c.name)}</h4>
    <dl><dt>Genre</dt><dd>${esc(c.genre_label)}</dd><dt>Instrument</dt><dd>${esc(c.instrument_label)}</dd><dt>Tempo</dt><dd>${c.bpm} BPM</dd>
    <dt>Length</dt><dd>${fmtTime(c.duration_seconds)} · ${c.note_count} notes</dd><dt>Created</dt><dd>${esc(new Date(c.created_at).toLocaleString())}</dd></dl>
    <div class="btn-row"><button class="btn" data-a="play">Open</button><button class="btn" data-a="midi">MIDI</button><button class="btn" data-a="cont">Continue</button><button class="btn danger" data-a="del">Delete</button></div></article>`,
    )
    .join("");
}
$("history").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const id = b.closest(".hcard").dataset.id;
  try {
    if (b.dataset.a === "play") {
      const c = (await api(`/api/music/${id}/metadata`)).composition;
      await loadComposition(c);
      location.hash = "#generate";
    } else if (b.dataset.a === "midi") {
      const { blob } = await fetchBlob(`/api/music/${id}/midi`);
      saveBlob(blob, `melodyforge-${id}.mid`);
    } else if (b.dataset.a === "cont") {
      const c = (await api(`/api/music/${id}/metadata`)).composition;
      await loadComposition(c);
      await continueComposition(id);
    } else if (b.dataset.a === "del") {
      await api(`/api/music/${id}`, { method: "DELETE" });
      if (S.comp?.id === id) {
        stopPlayback();
        S.comp = null;
        S.notes = [];
        S.duration = 0;
        $("nowPlaying").textContent = "No piece loaded";
        $("nowMeta").textContent = "";
        $("timeLabel").textContent = "0:00 / 0:00";
        drawRoll();
        setTransportButtons();
      }
      store.set(
        HISTORY_KEY,
        JSON.stringify(readHistory().filter((x) => x.id !== id)),
      );
      renderHistory();
    }
  } catch (err) {
    toast(
      err.status === 404
        ? "That composition is no longer available."
        : err.message,
    );
  }
});

/* -------------------------------------------------------------- boot */
if (typeof Tone === "undefined")
  toast("Missing Tone.js. Extract the complete ZIP before opening the app.");
applyTheme(
  store.get(
    "mf.theme",
    matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark",
  ),
);
frame();
init();
setTransportButtons();
