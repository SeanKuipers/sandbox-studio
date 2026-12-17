import type { ProviderStatus } from '../types.js';
import type { AiDriver, AiTurnInput, AiTurnResult } from './types.js';

/**
 * Built-in demo driver so anyone cloning Sandbox Studio can immediately
 * test chat, live site editing, previews, and share links with zero API keys.
 */
export class DemoDriver implements AiDriver {
  async getStatus(): Promise<ProviderStatus> {
    return {
      backend: 'demo',
      isolated: true,
      isolationLevel: 'demo',
      healthy: true,
      message:
        'Demo mode active (no AI credentials configured yet). Set AI_BACKEND=t3-sandbox, cli-sandbox, or api in .env to connect your real subscriptions.',
      providers: [
        {
          id: 'demo',
          label: 'Demo Studio Assistant',
          description: 'Built-in local preview assistant for testing Sandbox Studio without credentials.',
          models: [{ id: 'demo-builder', label: 'Demo Site Builder' }],
        },
      ],
      defaultProvider: 'demo',
      defaultModel: 'demo-builder',
    };
  }

  async runTurn(input: AiTurnInput): Promise<AiTurnResult> {
    const lower = input.userMessage.toLowerCase();
    const changedFiles: string[] = [];

    const wantsDark = lower.includes('dark') || lower.includes('midnight') || lower.includes('neon');
    const wantsPastel = lower.includes('pastel') || lower.includes('pink') || lower.includes('cozy') || lower.includes('peach');
    const wantsConfetti = lower.includes('confetti') || lower.includes('celebrate') || lower.includes('party');
    const wantsSiteChange =
      wantsDark ||
      wantsPastel ||
      wantsConfetti ||
      lower.includes('make') ||
      lower.includes('create') ||
      lower.includes('build') ||
      lower.includes('change') ||
      lower.includes('update') ||
      lower.includes('website') ||
      lower.includes('page') ||
      lower.includes('theme');

    if (wantsSiteChange) {
      const palette = wantsDark
        ? { bg: '#0f1020', card: '#1a1c33', text: '#f5f4ff', muted: '#b2b0d4', accent: '#a78bfa' }
        : wantsPastel
          ? { bg: '#fff5f7', card: '#ffffff', text: '#352238', muted: '#7a5c7e', accent: '#ec6b98' }
          : { bg: '#f4f7ff', card: '#ffffff', text: '#1a2036', muted: '#5a6382', accent: '#6366f1' };

      const escapedPrompt = input.userMessage
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

      const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${input.project.name}</title>
    <link rel="stylesheet" href="./styles.css" />
  </head>
  <body>
    <main class="wrap">
      <section class="hero">
        <span class="tag">${wantsDark ? '🌙 Midnight Mode' : wantsPastel ? '🌸 Cozy Pastel' : '✨ Live Sandbox'}</span>
        <h1>${input.project.name}</h1>
        <p class="lead">Updated from your prompt: <em>“${escapedPrompt}”</em></p>
        <div class="actions">
          <button id="magicBtn" type="button">${wantsConfetti ? 'Launch Confetti 🎉' : 'Say Hello ✨'}</button>
        </div>
        <p id="feedback" class="feedback"></p>
      </section>
      <section class="grid">
        <article class="tile">
          <h2>Instant Preview</h2>
          <p>Changes appear right away inside your isolated browser sandbox.</p>
        </article>
        <article class="tile">
          <h2>One-Click Share</h2>
          <p>Toggle a temporary share link anytime to send this page to friends.</p>
        </article>
      </section>
    </main>
    <script src="./app.js"></script>
  </body>
</html>
`;

      const css = `* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100vh;
  font-family: system-ui, -apple-system, sans-serif;
  background: ${palette.bg};
  color: ${palette.text};
  display: grid;
  place-items: center;
  padding: 2rem 1.25rem;
}
.wrap { max-width: 680px; width: 100%; display: grid; gap: 1.25rem; }
.hero, .tile {
  background: ${palette.card};
  border-radius: 24px;
  padding: 2rem;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.08);
}
.hero { text-align: center; }
.tag {
  display: inline-block;
  padding: 0.35rem 0.85rem;
  border-radius: 999px;
  background: ${palette.accent}22;
  color: ${palette.accent};
  font-weight: 700;
  font-size: 0.8rem;
}
h1 { margin: 1rem 0 0.5rem; font-size: 2.1rem; }
.lead { color: ${palette.muted}; line-height: 1.6; }
.actions { margin-top: 1.5rem; }
button {
  border: none;
  background: ${palette.accent};
  color: #fff;
  font-weight: 600;
  font-size: 1rem;
  padding: 0.85rem 1.5rem;
  border-radius: 999px;
  cursor: pointer;
}
.feedback { min-height: 1.4rem; margin: 1rem 0 0; color: ${palette.accent}; font-weight: 600; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 1rem; }
.tile h2 { margin: 0 0 0.4rem; font-size: 1.1rem; }
.tile p { margin: 0; color: ${palette.muted}; line-height: 1.5; }
`;

      const js = `const btn = document.getElementById('magicBtn');
const feedback = document.getElementById('feedback');
let count = 0;

btn?.addEventListener('click', () => {
  count += 1;
  feedback.textContent = ${
    wantsConfetti
      ? '`🎉🎉🎉 Confetti burst #${count}!`'
      : '`Sparkle activated (${count}) ✨`'
  };
});
`;

      input.workspace.writeFile(input.project, 'index.html', html);
      input.workspace.writeFile(input.project, 'styles.css', css);
      input.workspace.writeFile(input.project, 'app.js', js);
      changedFiles.push('index.html', 'styles.css', 'app.js');

      return {
        reply: `I updated your live site (**index.html**, **styles.css**, **app.js**) based on your request! Check out the Live Preview on the right.\n\n*(Running in Demo mode — configure \`AI_BACKEND=t3-sandbox\` in \`.env\` to connect your real T3 / Claude / Codex / Gemini subscriptions.)*`,
        provider: 'demo',
        model: 'demo-builder',
        changedFiles,
      };
    }

    return {
      reply: `Hey! I'm running in **Demo Mode** right now, so I can't answer open-ended AI questions until you connect a backend.\n\nTry asking me to **"build a pastel party page with confetti"** or **"switch the website to dark mode"** to see live sandbox previewing in action, or set \`AI_BACKEND=t3-sandbox\` in \`.env\` to connect all your T3 Code subscriptions!`,
      provider: 'demo',
      model: 'demo-builder',
      changedFiles,
    };
  }
}
