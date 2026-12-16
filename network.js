function parsePiece(bytes) {
  const midi = new Midi(bytes),
    ppq = midi.header.ppq;
  const notes = midi.tracks
    .filter((t) => !t.instrument.percussion)
    .flatMap((t) =>
      t.notes.map((n) => ({
        pitch: n.midi,
        start: n.ticks / ppq,
        duration: n.durationTicks / ppq,
        velocity: Math.round(n.velocity * 127),
      })),
    )
    .filter((n) => n.duration > 0 && n.pitch >= 21 && n.pitch <= 108)
    .sort((a, b) => a.start - b.start || b.pitch - a.pitch);
  if (
    notes.length < 16 ||
    notes.length > 30000 ||
    !(midi.duration >= 4 && midi.duration <= 3600)
  )
    throw Error("Use 16–30,000 pitched notes and 4–3,600 seconds of music.");
  const melody = notes.filter((n, i) => !i || n.start !== notes[i - 1].start);
  if (melody.length < 10) throw Error("Need at least 10 distinct onsets.");
  return {
    notes,
    melody,
    seconds: +midi.duration.toFixed(2),
    intervals: melody
      .slice(1)
      .map((n, i) => (120 + n.pitch - melody[i].pitch) % 12),
  };
}
function network(size, units) {
  const m = tf.sequential();
  m.add(tf.layers.embedding({ inputDim: 12, outputDim: 8, inputLength: size }));
  m.add(tf.layers.lstm({ units }));
  m.add(tf.layers.dense({ units: 12, activation: "softmax" }));
  return m;
}
async function fitGenre(pieces, params, progress, cancel) {
  const { epochs, batch_size, seq_len, hidden_dim } = params;
  function windows(set, limit) {
    const x = [],
      y = [];
    for (const { intervals: a } of set) {
      const step = Math.max(1, Math.ceil((a.length - seq_len) / limit));
      for (let i = seq_len; i < a.length; i += step) {
        x.push(a.slice(i - seq_len, i));
        y.push(a[i]);
      }
    }
    if (!x.length) throw Error("Choose a shorter sequence length.");
    return [
      tf.tensor2d(x, undefined, "int32"),
      tf.tidy(() => tf.oneHot(tf.tensor1d(y, "int32"), 12)),
    ];
  }
  const train = windows(pieces.slice(2), 48),
    val = windows(pieces.slice(0, 2), 64);
  const model = network(seq_len, hidden_dim),
    optimizer = tf.train.adam(0.012);
  const history = [],
    dataset = {
      files: pieces.length,
      train_windows: train[0].shape[0],
      val_windows: val[0].shape[0],
    };
  const architecture = {
    embed_dim: 8,
    hidden_dim,
    num_layers: 1,
    vocab_size: 12,
    parameters: model.countParams(),
  };
  let best;
  try {
    model.compile({ optimizer, loss: "categoricalCrossentropy" });
    await model.fit(...train, {
      epochs,
      batchSize: batch_size,
      validationData: val,
      verbose: 0,
      yieldEvery: 80,
      callbacks: {
        onBatchEnd() {
          if (cancel()) model.stopTraining = true;
        },
        onEpochEnd(i, logs) {
          if (cancel()) return;
          const row = {
            epoch: i + 1,
            train_loss: logs.loss,
            val_loss: logs.val_loss,
          };
          history.push(row);
          if (!best || row.val_loss < best.val_loss) {
            const weights = model
              .getWeights()
              .map((t) => ({ shape: t.shape, data: Array.from(t.dataSync()) }));
            best = {
              ...row,
              weights,
              best_epoch: i + 1,
              epochs_requested: epochs,
              trained_at: new Date().toISOString().slice(0, 10),
              architecture,
              dataset,
              history,
              seq_len,
              device: "TensorFlow.js CPU",
              size_kb: Math.ceil(JSON.stringify(weights).length / 1024),
            };
          }
          progress({ ...row, history, dataset, architecture });
        },
      },
    });
    return best;
  } finally {
    tf.dispose([...train, ...val]);
    model.dispose();
    optimizer.dispose();
  }
}
