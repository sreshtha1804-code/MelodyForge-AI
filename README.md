# 🎵 MelodyForge AI
### Imagine It. Generate It. Hear It.

**MelodyForge AI** is an AI-powered music composition platform that uses deep learning to generate original musical compositions. It allows users to explore AI-generated music, experiment with different musical genres and instruments, train models, and listen to their creations directly in the browser.

🌐 **Live Website:** https://melodyforge-ai-web.vercel.app/

---

## ✨ Features

- **AI Music Generation:** Generate original musical compositions using trained LSTM models.
- **Multiple Music Genres:** Explore Classical, Jazz, Ambient, Cinematic, Electronic, and Experimental music.
- **Instrument Selection:** Choose from Piano, Acoustic Grand Piano, Strings, Violin, Synthesizer, Organ, Guitar, and Flute.
- **Custom Music Controls:** Adjust tempo, duration, and creativity (temperature) to influence generated compositions.
- **AI Model Training:** Train and retrain genre-specific models using MIDI datasets.
- **Dataset Management:** Upload and validate custom MIDI files and prepare datasets for training.
- **Interactive Music Player:** Play, pause, resume, stop, and navigate through generated compositions.
- **Visual Music Experience:** Explore piano-roll visualization, audio waveform, and frequency spectrum displays.
- **MIDI Export:** Download generated compositions as MIDI files.
- **WAV Export:** Export compositions as WAV audio.
- **Composition History:** Access and manage previously generated compositions.
- **Dark & Light Themes:** Switch between dark and light appearance.
- **Browser-Based AI Processing:** Run the local music-generation engine directly in the browser.

---

## 🧠 How It Works

MelodyForge AI uses Long Short-Term Memory (LSTM) neural networks to learn musical patterns and generate new sequences.

The generation workflow:

1. Select a musical genre.
2. Choose an instrument.
3. Configure tempo, duration, and creativity.
4. Generate a musical composition.
5. Listen to the generated music.
6. Export your composition as MIDI or WAV.

The browser-based implementation uses TensorFlow.js to perform model operations locally.

---

## 🛠️ Technology Stack

| Technology | Purpose |
|---|---|
| HTML5 | Website structure |
| CSS3 | Styling and responsive interface |
| JavaScript | Application logic and interactions |
| TensorFlow.js | Machine learning and LSTM models |
| Tone.js | Audio synthesis and playback |
| @tonejs/midi | MIDI parsing and generation |
| Chart.js | Training dashboard visualizations |
| LocalStorage | Browser-side persistence |
| Vercel | Frontend hosting and deployment |
| Git & GitHub | Version control and source management |

---

## 🏗️ Project Structure

```text
MelodyForge-AI/
│
├── index.html
├── style.css
├── script.js
├── local.js
├── network.js
├── models.js
├── corpus.js
│
└── vendor/
    ├── Tone.js
    ├── Midi.js
    ├── tf.min.js
    ├── chart.umd.js
    ├── tone-LICENSE.md
    ├── midi-LICENSE.md
    ├── tfjs-LICENSE.txt
    └── chart.js-LICENSE.md
```

### File Descriptions

- `index.html` – Main application structure and interface.
- `style.css` – Application styling, responsive layouts, and themes.
- `script.js` – Main application logic, music generation controls, playback, and exports.
- `local.js` – Browser-based music generation engine and local data handling.
- `network.js` – LSTM neural network architecture and training implementation.
- `models.js` – Pre-trained model data.
- `corpus.js` – Music configuration, genre information, and MIDI training examples.
- `vendor/` – Third-party libraries required by the application.

---

## 🚀 Getting Started

You can access the deployed application directly or run it locally.

### 1. Clone the Repository

```bash
git clone https://github.com/YOUR_USERNAME/MelodyForge-AI.git
```

### 2. Navigate to the Project Directory

```bash
cd MelodyForge-AI
```

### 3. Run the Application

Since this is a browser-based frontend project, you can use the VS Code Live Server extension.

Alternatively, run:

```bash
python -m http.server 8000
```

### 4. Open in Your Browser

Visit:

```text
http://localhost:8000
```

The application should now be accessible locally.

---

## 🌐 Deployment

The frontend is deployed using **Vercel**.

**Live Application:** https://melodyforge-ai-web.vercel.app/

Deployment workflow:

1. Push the project source code to GitHub.
2. Connect the GitHub repository to Vercel.
3. Select the `Other` framework preset.
4. Configure the project root directory.
5. Deploy the application.

Vercel automatically builds and hosts the static frontend.

---

## 💾 Data Storage & Processing

The current browser-based implementation performs music generation and model training locally using TensorFlow.js.

- Uploaded MIDI datasets are processed in the browser.
- Model data and training results can be stored in browser storage.
- Composition history is maintained locally.
- Generated MIDI and WAV files can be exported to the user's device.

**Note:** Browser-local data is specific to the browser and device. Clearing site data may remove saved compositions and trained models. Export important compositions before clearing browser data.

---

## 🎯 Project Objectives

MelodyForge AI aims to explore the intersection of Artificial Intelligence, Deep Learning, and Music Technology.

The main objectives are:

- Demonstrate practical applications of LSTM-based sequence learning.
- Explore AI-assisted musical composition.
- Provide an interactive platform for experimenting with music generation.
- Make machine learning concepts accessible through a creative application.
- Combine neural networks, audio synthesis, and interactive visualization in one platform.

---

## 🔮 Future Improvements

- Advanced music-generation architectures.
- More musical genres and instruments.
- Improved musical structure and composition quality.
- Cloud-based model training and storage.
- User accounts and cross-device synchronization.
- Collaborative music creation.
- Enhanced audio-generation capabilities.

---

## 👩‍💻 Author

**Sreshtha Das**

B.Tech – Computer Science & Engineering

GitHub: [@sreshtha1804-code](https://github.com/sreshtha1804-code)

---

## 📜 License

This project is developed for educational and experimental purposes.

Third-party libraries included in the project retain their respective licenses. Refer to the license files in the `vendor/` directory for details.

---

<p align="center">
  🎶 <b>MelodyForge AI</b><br>
  <i>Turning imagination into music, one note at a time.</i>
</p>
