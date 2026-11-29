# AGENTS.md — Card-battler

Guidance for AI coding assistants collaborating on this repository.

## Project Reference
- **Game Type:** Card battler with deck-building mechanics
- **Target Platforms:** Browser (desktop & iPad Codespaces preview)
- **Engine:** Vite + vanilla JavaScript (or TypeScript as needed)
- **Core Goal:** Create an engaging, progressively complex turn-based card game with responsive UI

## Core Rules
1. **Cross-Platform Parity & Browser-Safe Code**: Never introduce Unix-only shell commands in `package.json` scripts or build steps. Use cross-platform Node.js ESM scripts (`.mjs`) and `cross-env`. Keep everything strictly pure JavaScript/TypeScript with no Node-only imports for browser bundling.
2. **Keep Secrets Out of Git**: Never commit API keys, tokens, or personal credentials. Use `.env` (gitignored) for optional local settings.
3. **Game State Management**: Keep game logic separate from UI rendering. Maintain clear separation between game rules (card effects, deck mechanics, turn flow) and presentation layers.
4. **Responsive Touch & Keyboard Controls**: Support both mouse/keyboard and touch input for iPad and desktop play. Never hide critical controls or interactions behind hover-only or keyboard-only mechanics.
5. **Performance & Browser Safety**: 
   - Avoid memory leaks; clean up event listeners and game objects when no longer needed.
   - Test regularly on iPad Safari and desktop browsers.
   - Keep bundled assets reasonably sized for fast load times.
6. **Human-Readable Data**: Keep card definitions, game configs, and balance data in clean, editable JSON files committed to Git so changes can be reviewed and iterated quickly.
7. **Auto-Commit, Push & Deploy After Verified Edits**: After each round of edits, run `npm test && npm run build` (if applicable) to verify everything passes, then immediately commit with a clear message and `git push origin main` for automatic deployment.
8. **Testing & Validation**: Write unit tests for critical game logic (card effects, turn resolution, deck management). Keep tests focused and maintainable.

## Common Commands
- `npm run dev` — Start Vite dev server (accessible on LAN / Codespaces HTTPS preview)
- `npm run build` — Production build to `dist/`
- `npm run preview` — Preview production build locally
- `npm test` — Run tests (if test suite exists)
- `npm run lint` — Lint code (if configured)

## Development Workflow
1. Create or update cards/game logic in separate modules
2. Test in browser via `npm run dev`
3. Run validation commands (`npm test`, `npm run lint`)
4. Commit with clear, descriptive messages
5. Push to main for auto-deployment

## Notes for Assistants
- Review existing game rules and card definitions before suggesting changes
- Ensure backward compatibility with existing game saves/data formats when possible
- Keep UI changes accessible and intuitive for new players
- Document non-obvious game mechanics or card interactions
