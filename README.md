# MicroPlanes web

Versione WebXR di MicroPlanes per Quest 3: https://mizioromano.github.io/microplanes/

Stesse regole, comandi, modelli e suoni della versione Unreal (`F:\MicroPlanes`), con più nemici, ombre vere e mobili che nascondono ciò che passa dietro.

## Modificare

I sorgenti sono in `src`; `main.js` è generato. Dopo una modifica:

```
npm install
npm run build
```

- `game.js`: regole, ondate (`enemyCount`), nemici, volo
- `room.js`: stanza letta dal visore, collisioni, sagome invisibili dei mobili
- `shapes.js`, `art.js`: modelli e materiali
- `effects.js`, `hud.js`, `sound.js`: effetti, scritte, suoni
- `main.js`: visore, controller, prova con la tastiera

GitHub Pages pubblica il ramo `gh-pages`.
