# Dot Swarm

[Open Dot Swarm](https://p10603797-ship-it.github.io/dot-swarm/) and ask a question to explore the sources in an interactive 3D brain. Tap a node to see its task, follow a citation to read the original, or bookmark a session for later.

## Install on iPhone

Open the link in Safari. Tap **Share → Add to Home Screen**. Turn on **Open as Web App** if shown, then tap **Add**. Launch the new icon while online so the app can cache its files.

## How research works

Dot Swarm runs entirely in your browser. It sends search terms directly to the public information providers you select, compares the results and assembles cited excerpts. No API keys or language model are required. The swarm size sets a task budget. Searches share results and skip redundant work, and providers can limit requests.

The app stores history and saved research in your browser. The Home Screen app may keep a separate archive. Once cached, saved results can be read offline. New questions and external links require a connection.

## Deployment

GitHub Pages serves the root of the `main` branch over HTTPS. All URLs for app files are relative to this project. The offline worker caches only the listed app assets. When changing those files, update the cache version in `sw.js` and keep the list in sync.

## Credits

The [anatomy credits](assets/CREDITS.txt) describe the changes to the original CC BY 4.0 mesh. Manrope is bundled with its [SIL Open Font License](assets/Manrope-license.txt). Interface graphics were generated with ForgeGUI.

