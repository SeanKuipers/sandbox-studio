export interface ProjectTemplate {
  id: string;
  name: string;
  tagline: string;
  emoji: string;
  suggestedPrompts: string[];
  files: Record<string, string>;
}

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: 'blank',
    name: 'Blank Canvas',
    tagline: 'Clean starter page ready for any idea or AI chat.',
    emoji: '✨',
    suggestedPrompts: [
      'Turn this into a cozy pastel moodboard with photo cards and quotes',
      'Build a weekend trip planner with packing checklist and budget tracker',
      'Create a minimalist pomodoro timer with lo-fi colors',
    ],
    files: {
      'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>My Sandbox Creation</title>
    <link rel="stylesheet" href="./styles.css" />
  </head>
  <body>
    <main class="card">
      <span class="pill">Sandbox Studio</span>
      <h1>Ready to build something fun?</h1>
      <p>
        Tell the AI on the left what you want to make — a party invite, a recipe card,
        a mini game, or a personal page — and watch it appear live right here.
      </p>
      <button id="sparkleBtn" type="button">Test interactivity ✨</button>
      <p id="status" class="status"></p>
    </main>
    <script src="./app.js"></script>
  </body>
</html>
`,
      'styles.css': `:root {
  color-scheme: light;
  --bg: #faf7ff;
  --card: #ffffff;
  --text: #1f1b2e;
  --muted: #5d5672;
  --accent: #7c5cff;
  --accent-hover: #6746f5;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 2rem;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  background: radial-gradient(circle at top left, #efe9ff, var(--bg) 60%);
  color: var(--text);
}

.card {
  max-width: 540px;
  width: 100%;
  background: var(--card);
  border-radius: 24px;
  padding: 2.5rem;
  box-shadow: 0 20px 50px rgba(31, 27, 46, 0.08);
  text-align: center;
}

.pill {
  display: inline-block;
  font-size: 0.8rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--accent);
  background: #f1ecff;
  padding: 0.35rem 0.8rem;
  border-radius: 999px;
  margin-bottom: 1rem;
}

h1 {
  margin: 0 0 0.75rem;
  font-size: 2rem;
  line-height: 1.2;
}

p {
  margin: 0 0 1.5rem;
  color: var(--muted);
  line-height: 1.6;
}

button {
  appearance: none;
  border: none;
  background: var(--accent);
  color: white;
  font-weight: 600;
  font-size: 1rem;
  padding: 0.85rem 1.5rem;
  border-radius: 999px;
  cursor: pointer;
  transition: transform 0.15s ease, background 0.15s ease;
}

button:hover {
  background: var(--accent-hover);
  transform: translateY(-1px);
}

.status {
  margin-top: 1rem;
  margin-bottom: 0;
  min-height: 1.4rem;
  font-weight: 500;
  color: var(--accent);
}
`,
      'app.js': `const btn = document.getElementById('sparkleBtn');
const statusEl = document.getElementById('status');
let clicks = 0;

btn?.addEventListener('click', () => {
  clicks += 1;
  statusEl.textContent = \`Everything is live! Clicked \${clicks} time\${clicks === 1 ? '' : 's'} ✨\`;
});
`,
    },
  },
  {
    id: 'invite',
    name: 'Event / Party Invite',
    tagline: 'Shareable dinner, birthday, or hangout invite with interactive RSVP.',
    emoji: '🎉',
    suggestedPrompts: [
      'Customize this for a Friday night taco & board game hangout at 7 PM',
      'Add a countdown timer and a dress code section',
      'Make the theme warm sunset orange with animated confetti on RSVP',
    ],
    files: {
      'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>You're Invited!</title>
    <link rel="stylesheet" href="./styles.css" />
  </head>
  <body>
    <main class="invite">
      <div class="badge">You're Invited</div>
      <h1>Cozy Dinner &amp; Game Night</h1>
      <p class="subtitle">Good food, great playlists, and questionable board-game alliances.</p>

      <section class="details">
        <div><strong>When</strong><span>Saturday · 7:00 PM</span></div>
        <div><strong>Where</strong><span>Our Place</span></div>
        <div><strong>Bring</strong><span>Your favorite snack or drink</span></div>
      </section>

      <form id="rsvpForm" class="rsvp">
        <input id="guestName" type="text" placeholder="Your name" required />
        <button type="submit">Count me in! 🎉</button>
      </form>
      <p id="rsvpNote" class="note"></p>
    </main>
    <script src="./app.js"></script>
  </body>
</html>
`,
      'styles.css': `* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 1.5rem;
  font-family: system-ui, -apple-system, sans-serif;
  background: linear-gradient(135deg, #fff1eb 0%, #fde2e4 50%, #e8e6ff 100%);
  color: #2b213a;
}
.invite {
  max-width: 500px;
  width: 100%;
  background: rgba(255, 255, 255, 0.92);
  backdrop-filter: blur(10px);
  border-radius: 28px;
  padding: 2.5rem 2rem;
  box-shadow: 0 24px 60px rgba(43, 33, 58, 0.12);
  text-align: center;
}
.badge {
  display: inline-block;
  padding: 0.35rem 0.9rem;
  border-radius: 999px;
  background: #ffece6;
  color: #d9534f;
  font-weight: 700;
  font-size: 0.8rem;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
h1 { margin: 1rem 0 0.5rem; font-size: 2rem; }
.subtitle { margin: 0 0 1.75rem; color: #5f536e; line-height: 1.5; }
.details {
  display: grid;
  gap: 0.75rem;
  background: #faf8fc;
  border-radius: 18px;
  padding: 1.25rem;
  margin-bottom: 1.75rem;
  text-align: left;
}
.details div { display: flex; justify-content: space-between; gap: 1rem; }
.details strong { color: #7c5cff; }
.rsvp { display: flex; gap: 0.5rem; }
input {
  flex: 1;
  padding: 0.8rem 1rem;
  border-radius: 12px;
  border: 1px solid #dfd8ec;
  font-size: 1rem;
}
button {
  border: none;
  background: #7c5cff;
  color: #fff;
  font-weight: 600;
  padding: 0.8rem 1.25rem;
  border-radius: 12px;
  cursor: pointer;
}
.note { min-height: 1.5rem; margin: 1rem 0 0; font-weight: 600; color: #2b8a57; }
`,
      'app.js': `const form = document.getElementById('rsvpForm');
const nameInput = document.getElementById('guestName');
const note = document.getElementById('rsvpNote');

form?.addEventListener('submit', (event) => {
  event.preventDefault();
  const name = nameInput.value.trim();
  if (!name) return;
  note.textContent = \`Yay, can't wait to see you there, \${name}! 🥳\`;
  nameInput.value = '';
});
`,
    },
  },
  {
    id: 'link-in-bio',
    name: 'Personal Links Page',
    tagline: 'Clean link-in-bio card for socials, projects, and favorite spots.',
    emoji: '🌿',
    suggestedPrompts: [
      'Change the palette to sage green and cream with my book recommendations',
      'Add a Spotify currently-listening widget card',
      'Add a dark/light theme toggle button in the top right',
    ],
    files: {
      'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>My Links</title>
    <link rel="stylesheet" href="./styles.css" />
  </head>
  <body>
    <main class="profile">
      <div class="avatar">🌿</div>
      <h1>Your Name</h1>
      <p class="bio">Coffee enthusiast · Weekend baker · Sharing favorite links &amp; ideas.</p>
      <nav class="links">
        <a href="#favorites" class="link">☕ Favorite Coffee Spots</a>
        <a href="#recipes" class="link">🥐 Go-To Recipes</a>
        <a href="#playlist" class="link">🎧 Chill Playlist</a>
        <a href="#reading" class="link">📚 Currently Reading</a>
      </nav>
    </main>
  </body>
</html>
`,
      'styles.css': `* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 2rem 1rem;
  font-family: system-ui, -apple-system, sans-serif;
  background: linear-gradient(180deg, #f3f7f2 0%, #e6efe6 100%);
  color: #1f2e24;
}
.profile {
  width: 100%;
  max-width: 420px;
  text-align: center;
}
.avatar {
  width: 84px;
  height: 84px;
  margin: 0 auto 1rem;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 2.25rem;
  background: white;
  box-shadow: 0 10px 25px rgba(31, 46, 36, 0.08);
}
h1 { margin: 0 0 0.4rem; font-size: 1.7rem; }
.bio { margin: 0 0 1.75rem; color: #4f6356; }
.links { display: grid; gap: 0.85rem; }
.link {
  display: block;
  padding: 1rem 1.25rem;
  border-radius: 16px;
  background: white;
  color: inherit;
  text-decoration: none;
  font-weight: 600;
  box-shadow: 0 8px 20px rgba(31, 46, 36, 0.06);
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}
.link:hover {
  transform: translateY(-2px);
  box-shadow: 0 14px 28px rgba(31, 46, 36, 0.1);
}
`,
    },
  },
  {
    id: 'quiz',
    name: 'Mini Quiz / Game',
    tagline: 'Interactive quiz or tiny browser game you can customize in seconds.',
    emoji: '🎮',
    suggestedPrompts: [
      'Turn this into a 5-question "Which Coffee Drink Are You?" personality quiz',
      'Make a cozy memory card matching game with cute emojis',
      'Add a progress bar and shareable result card at the end',
    ],
    files: {
      'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Quick Vibe Quiz</title>
    <link rel="stylesheet" href="./styles.css" />
  </head>
  <body>
    <main class="quiz">
      <div id="stage"></div>
    </main>
    <script src="./app.js"></script>
  </body>
</html>
`,
      'styles.css': `* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 1.5rem;
  font-family: system-ui, -apple-system, sans-serif;
  background: #141320;
  color: #f4f2ff;
}
.quiz {
  width: 100%;
  max-width: 480px;
  background: #1e1c2e;
  border: 1px solid #2f2c47;
  border-radius: 24px;
  padding: 2rem;
}
h1 { margin: 0 0 0.75rem; font-size: 1.6rem; }
p { color: #b7b2d6; line-height: 1.5; }
.options { display: grid; gap: 0.75rem; margin-top: 1.5rem; }
button {
  width: 100%;
  text-align: left;
  padding: 0.95rem 1.1rem;
  border-radius: 14px;
  border: 1px solid #383457;
  background: #27243d;
  color: #fff;
  font-size: 1rem;
  cursor: pointer;
}
button:hover { border-color: #9b87f5; background: #312d4d; }
`,
      'app.js': `const questions = [
  {
    q: 'Pick your ideal Sunday morning:',
    options: [
      { label: '☕ Quiet café with a pastry', score: 'cozy' },
      { label: '🥾 Spontaneous trail adventure', score: 'explorer' },
      { label: '🎨 Making something creative at home', score: 'maker' },
    ],
  },
  {
    q: 'Pick a color palette:',
    options: [
      { label: '🍑 Warm peach & cream', score: 'cozy' },
      { label: '🌊 Ocean blue & sunlight', score: 'explorer' },
      { label: '🪻 Lavender & midnight', score: 'maker' },
    ],
  },
];

const results = {
  cozy: { title: 'Cozy Curator ☕', desc: 'You turn ordinary afternoons into memorable rituals.' },
  explorer: { title: 'Curious Explorer 🧭', desc: 'You love discovering hidden gems and new spots.' },
  maker: { title: 'Creative Spark ✨', desc: 'You love dreaming up ideas and bringing them to life.' },
};

const stage = document.getElementById('stage');
let index = 0;
const counts = { cozy: 0, explorer: 0, maker: 0 };

function render() {
  if (index >= questions.length) {
    const winner = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
    const res = results[winner];
    stage.innerHTML = \`<h1>\${res.title}</h1><p>\${res.desc}</p><div class="options"><button id="restart">Play again ↻</button></div>\`;
    document.getElementById('restart').onclick = () => {
      index = 0;
      counts.cozy = counts.explorer = counts.maker = 0;
      render();
    };
    return;
  }

  const current = questions[index];
  stage.innerHTML = \`<h1>\${current.q}</h1><p>Question \${index + 1} of \${questions.length}</p><div class="options"></div>\`;
  const box = stage.querySelector('.options');
  current.options.forEach((opt) => {
    const btn = document.createElement('button');
    btn.textContent = opt.label;
    btn.onclick = () => {
      counts[opt.score] += 1;
      index += 1;
      render();
    };
    box.appendChild(btn);
  });
}

render();
`,
    },
  },
];

export function getTemplateById(id: string): ProjectTemplate {
  return PROJECT_TEMPLATES.find((t) => t.id === id) ?? PROJECT_TEMPLATES[0];
}
