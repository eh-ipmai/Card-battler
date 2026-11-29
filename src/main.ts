import './style.css';

const app = document.getElementById('app');
if (app) {
  app.innerHTML = `
    <div class="container">
      <h1>🎴 Card Battler</h1>
      <p>A turn-based card game with deck-building mechanics</p>
      <button class="btn-primary">Start Game</button>
    </div>
  `;
}
