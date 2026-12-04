<p align="center">
  <img src="static/texbrain-logo-readme.svg" alt="texbrain logo" width="80" />
</p>

<h1 align="center">TeXbrain</h1>

<p align="center">
  A free, open-source LaTeX editor that runs entirely in your browser.<br/>
  No accounts. No installs. No servers. Just open a tab and write.
</p>

<p align="center">
  <a href="https://tex.swimmingbrain.dev"><strong>Try it now &rarr; tex.swimmingbrain.dev</strong></a>
</p>

I built this because I was tired of paying for features that should be free. I wrote my thesis last year in LaTeX and spent more time fighting tooling than actually writing. Online solutions lock git sync behind a paywall. Local setups break between machines. I wanted something that just works. Open a browser, write LaTeX, get a PDF.

So I built it.

> **This fork** adds compiling with your own TeX installation, a Draft switch and click-to-source. Jump to [Local setup](#local-setup-compile-with-your-own-tex-step-by-step) for the step by step install from clone to first compile.

## What it does

texbrain is a full LaTeX editor that compiles your `.tex` files to PDF directly in the browser. There is no backend. No server processing your files. Everything (the editor, the compiler, the git client) runs client-side.

You can open a local project folder, edit your files, see the PDF update, commit your changes, and push to GitHub. All from one tab.

Type, and the PDF follows a second after you stop:

<p align="center">
  <img src="docs/latex.gif" alt="A line and a formula typed into main.tex, the PDF shows them a second later" width="800" />
</p>

## Features

- **LaTeX compilation in the browser.** Uses a WebAssembly port of pdfTeX (SwiftLaTeX). Your `.tex` files are compiled to PDF without ever leaving your machine. Packages are loaded on demand and cached locally, so the first compile only downloads what your document actually uses. Recompilations take 1 to 5 seconds depending on project complexity.
- **Most of CTAN, loaded on demand.** Common packages ship with the app. Anything else (`memoir`, `abntex2`, KOMA-Script, you name it) is resolved automatically from a TeX Live mirror the first time a document needs it, then cached locally for offline use.
- **Live PDF preview.** Rendered with pdf.js. Multi-page, zoomable, with text selection.
- **Full git integration.** Clone repos, create branches, stage files, commit, push, pull, merge. All powered by isomorphic-git running in the browser, directly on your project folder, so a terminal and TeXbrain see the same repository. No CLI needed. See [Git, step by step](#git-step-by-step).
- **Local file system access.** Uses the File System Access API to read and write directly to your project folder on disk (Chrome/Edge).
- **Multi-file projects.** File tree, tabs, drag-and-drop. Supports `.tex`, `.bib`, `.sty`, `.cls` and more.
- **CodeMirror 6 editor.** Syntax highlighting, autocomplete for 70+ LaTeX commands, bracket matching, code folding, snippets, dark/light theme.
- **Command palette.** Quick access to actions via keyboard shortcut.
- **Snippet picker.** Math environments, document structures, Greek letters, common commands. Searchable and categorized.
- **Works offline.** Once loaded, the app works without an internet connection. Compilation is local, editing is local. Packages you've compiled with before are cached; only a package you've never used needs the network once.
- **Project templates.** Start from scratch or pick a template (article, thesis, beamer, report, CV, letter, minimal).

## How it works under the hood

There's no magic and no backend.

**Editor.** Built on [CodeMirror 6](https://codemirror.net/) with a custom LaTeX grammar (Lezer parser), autocomplete provider, and theme system. The editor supports multiple open files via tabs and writes straight to the files on disk, which is also where git looks.

**Compiler.** LaTeX compilation uses [SwiftLaTeX](https://github.com/SwiftLaTeX/SwiftLaTeX)'s pdfTeX engine compiled to WebAssembly. The engine runs in a memory filesystem (MEMFS), where your project files are written before each compilation. When the engine asks for a file it doesn't have (a class, package, font, ...), the service worker resolves it through a chain: previously cached files first, then the package subset bundled with the app, then a TeX Live mirror (a texmf-dist mirror on jsDelivr, with a community SwiftLaTeX server as fallback). Every resolved file is stored in the browser's cache storage, so each package is downloaded at most once. After the first successful compile, the bundled subset is also prefetched in the background so the core package set works offline.

**Git.** All git operations use [isomorphic-git](https://isomorphic-git.org/), a pure JavaScript implementation of git. It runs straight on your project folder through a small adapter around the File System Access API, so the `.git` directory lives next to your `.tex` files like it would with a terminal, and a folder that already is a repository is picked up as is. Remote operations (push/pull/clone) go through a CORS proxy since browsers can't speak the git protocol directly.

**PDF viewer.** Rendered with [pdf.js](https://mozilla.github.io/pdf.js/), Mozilla's PDF rendering library. Supports multi-page rendering with a text layer for selection and search.

**File system.** The app uses the [File System Access API](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API) to read/write your actual files on disk. This requires a Chromium-based browser (Chrome, Edge, Arc, Brave). For other browsers, there's a fallback using the Origin Private File System (OPFS).

**Frontend.** [SvelteKit](https://kit.svelte.dev/) with the static adapter. The entire app is pre-built to static HTML/CSS/JS and deployed to GitHub Pages. No SSR, no API routes, no server. [Tailwind CSS](https://tailwindcss.com/) handles styling.

## When something doesn't compile

LaTeX errors are famous for being unreadable, so TeXbrain does the reading for you. The Problems tab turns the log into cards: a headline in plain words ("Unknown command \foo", "Math outside math mode", "Package doesnotexist not found"), what it means, what to try, the file and line, and the source line exactly as TeX read it with a bar where it stopped. Click a card and the editor jumps there, opening the file if it has to. Errors that TeX can't place, a missing package for example, are placed by searching your sources for them.

Warnings get the same treatment (undefined labels, citations, hyperref bookmarks). Notes about margins and stretched lines are there too, hidden until you switch them on. Every card can be copied as text, "Copy all" gives you a report to paste anywhere, and problems that look like TeXbrain's fault rather than your document's have a link that opens a prefilled issue.

The Log tab still has everything the engine printed, with colors, line numbers, search, a full/clean toggle, copy and download.

## Git, step by step

Git in TeXbrain works on the folder you opened, the same way a terminal would. A hidden `.git` directory sits next to your `.tex` files, so you can switch between TeXbrain, the command line and any other editor without anything getting out of sync. Folders that already are repositories are picked up as they are, history included.

1. **Start tracking a project.** Open a folder, press the Git button (or Ctrl+G), fill in your name and email once and hit Start. TeXbrain offers a `.gitignore` for the files LaTeX leaves behind while compiling.
2. **Commit.** Save your files, open the Changes tab, stage what you want in the commit (or stage all), write a line about what you did and press Commit. Every file has a diff view and a discard button.
3. **Put it online.** The Sync tab walks you through it: create an empty repository on GitHub (or GitLab, Codeberg, ...), paste its HTTPS address, add a personal access token, push. From then on the tab shows how many commits you have to push or pull, and Fetch, Pull and Push are one click each.
4. **Clone.** Clone Repository on the welcome screen or in the sidebar. Private repository? Open "Private repository? Add a token" in the dialog first, the token is what lets the browser in.
5. **Branches.** Create one for a rewrite, switch, merge back. Switching writes the other branch's files into your folder, so what you see in the editor is always what is on disk. Unsaved edits are kept and you are told about them.

A few things to know:

- Browsers can't speak the git protocol directly, so clone, fetch, pull and push go through a CORS proxy. The default is `cors.isomorphic-git.org`, run by the isomorphic-git project, and your token passes through it. You can point TeXbrain at your own proxy in the git settings, it is a [tiny node app](https://github.com/isomorphic-git/cors-proxy).
- The token is stored in your browser's localStorage and nowhere else. Remove it in the settings when you are on a shared computer.
- When both sides changed the same lines, nothing is touched and you get told which files, so you can sort it out in a terminal. Conflict resolution inside the editor is on the list.

## Bridge

The bridge connects TeXbrain to [brainBRIDGE](https://github.com/swimmingbrain/brainbridge), a small server on your computer, so a coding agent can write into your project, compile it and look at the PDF, for example to write up a page of your handwritten notes from [braiNOTES](https://github.com/swimmingbrain/brainotes).

<p align="center">
  <img src="docs/bridge.gif" alt="Bridge: connect from the palette turns the status bar segment green, the server puts a section and a table into main.tex and the PDF follows, the braiNOTES button opens the linked notebook" width="800" />
</p>

- Open [tex.swimmingbrain.dev/editor?bridge](https://tex.swimmingbrain.dev/editor?bridge) or run `Bridge: connect` from the command palette. Allow the local connection when the browser asks and the Bridge segment in the status bar turns green. `Bridge: disconnect` switches it off.
- `Link braiNOTES notebook` in the palette ties the project to a notebook, the braiNOTES button in the top bar then opens it.
- Every edit that comes over the bridge is one undo step in the editor.
- The socket only goes to 127.0.0.1, your files still never leave your computer.

## Known limitations

- **pdfTeX only.** No XeTeX or LuaTeX, so `fontspec`, `polyglossia`, the TikZ `graphdrawing` library and anything else that needs them won't compile.
- **No bibtex or biber.** The engine doesn't ship either. Documents using `biblatex` get a plain `thebibliography` generated from the `.bib` file, so references show up but the citation style is ignored. Classic `bibtex` workflows need a `.bbl` in the project. A real bibtex in WASM is next on the list.
- **TeX Live 2020 era.** Packages are pinned to the same era as the engine's format file, so newer package versions aren't available.
- **Git remotes need a CORS proxy.** Browsers can't speak the git protocol directly. The default proxy is configurable, see below.
- **No merge conflict resolution in the editor.** A pull or merge that conflicts is aborted and tells you which files, the rest is a job for a terminal. Submodules, symlinks and git LFS are not supported either.
- **Direct folder access is Chromium only.** Firefox and Safari fall back to a virtual filesystem, see [Browser support](#browser-support).
- **The compiler runs in the folder of the main file.** Like `cd thesis && pdflatex main.tex` would, so one repository can hold several documents in folders of their own and `\input{chapters/intro}` means the folder next to the main file. Files above that folder, as in `\input{../shared/macros}`, are out of the compiler's reach.

## Security and privacy

Everything runs in your browser. Your files never leave your machine unless you explicitly push to a remote.

- **No telemetry, no analytics, no tracking.**
- **No accounts, no cookies, no data collection.**
- Git authentication tokens are stored in your browser's localStorage. They never touch a server I control.
- LaTeX compilation happens in a WebAssembly sandbox. There are no shell commands being executed. No `pdflatex`, no `exec()`, no `spawn()`.
- Git operations use a JavaScript library, not CLI commands. No command injection is possible.
- The CORS proxy for git remotes is a known trade-off. By default it uses `cors.isomorphic-git.org` (the isomorphic-git project's public proxy). You can point it at your own if you prefer.
- Packages that aren't bundled are fetched from public TeX Live mirrors on demand. Only package filenames are sent, never your document content. Fetched files are cached locally, so this happens once per package. The fallback server can be changed or disabled entirely via the `texliveMirror` preference (empty string turns it off).
- LaTeX and TeX are free and open-source software. This project uses them. It doesn't redistribute or modify their source.

## Tech stack

| Layer | Technology |
|-------|-----------|
| Framework | Svelte 5 + SvelteKit (static adapter) |
| Editor | CodeMirror 6 + custom LaTeX language support |
| Compiler | pdfTeX via WebAssembly (SwiftLaTeX) |
| Git | isomorphic-git + LightningFS |
| PDF | pdf.js |
| Styling | Tailwind CSS 4 |
| Language | TypeScript |
| Deployment | GitHub Pages |

## Local setup: compile with your own TeX (step by step)

This fork can compile with the TeX installation on your computer (MiKTeX, TeX Live, MacTeX)
instead of the in-browser engine. Everything still runs on your machine, nothing is uploaded.

What you get over the browser engine:

- the full package set, XeTeX and LuaTeX (fontspec etc.), biber and biblatex
- **Draft** button: skips images so compiles are fast while writing, switch it off for the full build
- **Click to source / click to PDF** (SyncTeX): double-click the PDF to jump to the line in the editor,
  double-click in the editor to see the spot on the PDF
- the same editor, preview, git panel and Problems tab as upstream

It has two parts that run together:

| Part | What it is | Address |
|------|------------|---------|
| App | the editor (SvelteKit, runs in the browser) | http://127.0.0.1:5173 |
| Compile server | a small Node script that runs `latexmk` and `synctex` for the app (`local-compile/server.mjs`) | http://127.0.0.1:7333 |

If the compile server is not running, the app silently falls back to the browser engine.

### 1. Install the prerequisites

| Tool | Why | Check it with |
|------|-----|---------------|
| [Git](https://git-scm.com/downloads) | to clone the repo | `git --version` |
| [Node.js](https://nodejs.org) 18 or newer | runs the app and the compile server | `node -v` |
| [pnpm](https://pnpm.io/installation) 9 | installs the dependencies | `pnpm -v` |
| A TeX distribution | does the actual compiling | `latexmk -v` and `synctex help` |
| Chrome or Edge | needs the File System Access API to open folders | |

TeX distribution:

- **Windows:** [MiKTeX](https://miktex.org/download). `latexmk` needs Perl; MiKTeX asks for it on first use,
  or install [Strawberry Perl](https://strawberryperl.com).
- **macOS:** [MacTeX](https://tug.org/mactex/) (or `brew install --cask mactex-no-gui`).
- **Linux:** TeX Live, for example `sudo apt install texlive-full latexmk biber` (Debian/Ubuntu).

No pnpm yet? Either `npm install -g pnpm@9`, or put `npx pnpm@9` in front of every pnpm command below.

Windows only, one MiKTeX setting worth doing now: open **MiKTeX Console, Settings, General** and set
**Install missing packages on-the-fly** to **Always**. Otherwise MiKTeX can open a dialog in the background
the first time a package is needed, and the compile looks like it hangs.

Check that everything is on your PATH (open a new terminal first):

```
git --version
node -v
pnpm -v
latexmk -v
synctex help
biber --version
```

### 2. Clone

Put the project on a **local disk** (for example `C:\Users\you\texbrain` or `~/texbrain`).
Network drives (`\\server\share`) don't work: pnpm can't create symlinks there and Windows can't run
npm scripts from a UNC path.

```
git clone https://github.com/<your-username>/<your-repo>.git texbrain
cd texbrain
```

(For the original upstream project: `https://github.com/swimmingbrain/texbrain.git`. It does not have the
local compile server.)

### 3. Install dependencies

```
pnpm install
```

### 4. Start it

```
pnpm dev:local
```

This starts the compile server and the app together. You should see two lines like:

```
texbrain local compile server on http://127.0.0.1:7333 (engine: pdf)
➜  Local:   http://127.0.0.1:5173/
```

Leave the terminal open, **Ctrl+C** stops both. To run them separately (two terminals):

```
pnpm compile-server     # terminal 1
pnpm dev                # terminal 2
```

Open **http://127.0.0.1:5173/editor** in Chrome or Edge. (`http://localhost:5173` works too.)

### 5. Open your document

1. Click **Open folder** and choose the folder that contains your `.tex` files.
2. If the folder has several `.tex` files, pick the main file with the label next to the Auto button.
3. Press **Compile** (or **Ctrl+Enter**). The first build of a document can take a while,
   later ones reuse the auxiliary files.

**Recent folders.** The **Recent** button next to *Open Folder* lists the last 10 folders you opened,
created or cloned, newest first (the welcome screen shows the same list). Click one to open it. The
browser asks once for permission to use the folder again, click *Allow*. The x removes one entry,
*Clear list* removes all. The list is stored in this browser only. If a folder was moved or deleted
it is dropped from the list when you click it.

Folder rules from the browser, not from TeXbrain:

- Chrome and Edge refuse some places: Desktop, Documents and Downloads themselves, system folders and
  network shares. Use a normal subfolder, for example `C:\Users\you\latex-projects\my-thesis`.
- The OneDrive folder works if you pick a subfolder inside it. Set big image files to
  "Always keep on this device" so they can be read.
- *New project* creates a subfolder inside the folder you pick, so pick a plain parent folder
  and give the project a simple name (letters, digits, dashes).

### 6. Use the features

**Auto.** The PDF follows your typing a moment after you stop. Turn it off to compile only on Ctrl+Enter.

**Draft.** Click **Draft** and compiles skip all images (they become empty boxes of the right size),
so a document with heavy graphics compiles in a fraction of the time. Click it again to switch back to the
full compile with every image. Draft only works with the local compile server.

**Jump from the PDF to the source.** Double-click a word in the PDF. The editor opens the right
file and marks that word in bright amber, with dark text on it so it reads on both the dark and the
light theme, for a couple of seconds. If the word can't be found in the source line (math, markup),
the whole line is marked instead.

**Jump from the source to the PDF.** The PDF scrolls to the spot and marks it in green, without a
border, on top of the text:

- double-click a word in the editor: that word is marked
- select several words and press **Alt+J**: that phrase is marked
- triple-click a line (or press **Alt+J** with nothing selected): the whole line is marked, and a source
  line that wraps over several PDF lines gets all of them

Without SyncTeX data it falls back to an approximate jump. If you edited since the last compile,
recompile first (Auto does it for you), the positions come from the last build.

**Bibliography.** biblatex with `backend=biber` and classic BibTeX both work, `latexmk` runs the right tool.

### Edit together live (Collab button)

Two or more people edit the same document at the same time, with colored cursors and names. It is all
buttons, no terminal, and nothing to host or pay for.

**Start a session (host)**

1. Open your project, then click **Collab** in the top bar.
2. Type your name and click **Start Collaboration**. Optionally set a password first.
3. Click the copy icon next to **Share Code** and send the code to your collaborator (chat, email).

**Join a session (collaborator)**

1. Open TeXbrain (this fork, running as in step 4), click **Collab**.
2. Type your name, paste the code under **Join a Session** (add the password if there is one), click **Join Session**.
3. The files appear in your tabs. Edit, and you both see changes and cursors as they happen.

**How it behaves**

- **Compiling:** the host's computer compiles (with the host's TeX, so images and packages are the host's).
  When the collaborator presses Compile, the host compiles and the PDF shows up for both.
  The host must keep the editor open.
- **Saving:** the files live in the host's folder. The host's **Save** writes everyone's merged edits to disk.
  Collaborators get an in-browser copy.
- **Privacy:** edits go directly between the browsers (WebRTC) and are encrypted. The share code contains the
  key, so send it only to people you trust, and use the password option for a second factor.
- **Finding each other:** browsers meet through public community Nostr relays (via the
  [Trystero](https://github.com/dmotz/trystero) library). Only encrypted connection offers pass through them,
  never your text. No account, no server of yours.
- **Both must be online at the same time.** Click **Collab, Leave Session** to end it.
- **Strict networks:** some company or university networks block direct browser-to-browser connections.
  If the other person never shows up in the list, try the other person on a different network
  (for example a phone hotspot). A relay for such networks (TURN) can be added to `src/lib/collab/provider.ts`.

### 7. Options

Set these before starting the server.

| Variable | Default | Meaning |
|----------|---------|---------|
| `ENGINE` | `pdf` | `pdf` (pdfLaTeX), `xelatex` or `lualatex` |
| `PORT` | `7333` | port of the compile server |
| `ORIGINS` | localhost and 127.0.0.1 on ports 5173 and 4173 | comma separated page origins the server accepts |

```
# Linux / macOS / Git Bash
ENGINE=xelatex pnpm dev:local

# Windows PowerShell
$env:ENGINE = 'xelatex'; pnpm dev:local

# Windows cmd
set ENGINE=xelatex && pnpm dev:local
```

If you change `PORT`, also run this once in the browser console of the app so it knows where to look:
`localStorage.setItem('texbrain-local-compile-url', 'http://127.0.0.1:<port>')`

### 8. Update later

```
git pull
pnpm install
```

### 9. Something is wrong

| Symptom | What to check |
|---------|---------------|
| The app compiles, but with the browser engine (no Draft effect, no click-to-source) | The compile server isn't reachable. Open http://127.0.0.1:7333/health, it should answer `{"ok":true,...}`. Start it with `pnpm compile-server`. |
| `403 origin not allowed` in the server | You opened the app on an address that is not in `ORIGINS`. Use `http://127.0.0.1:5173`, or add your address to `ORIGINS`. |
| `latexmk` not found, or `perl` errors | Install Perl (Strawberry Perl on Windows). Without `latexmk` the server falls back to two plain `pdflatex` passes, which works but has no bibliography step. |
| Compile hangs the first time (Windows) | MiKTeX is waiting to install a package. Set "Install missing packages on-the-fly" to Always (step 1), or compile once in the MiKTeX Console. |
| `Package ... not found` | Install the package in your TeX distribution (MiKTeX Console, Packages tab; TeX Live: `tlmgr install <pkg>`). |
| Double-click does nothing / "No source location" | Compile once with the local server so a SyncTeX file exists. Text that comes from a package or class file has no source in your project. |
| `getDirectoryHandle ... security policy` when creating a project | The browser blocks that folder. Pick another folder, see step 5. |
| `pnpm install` fails with a symlink error | The project is on a network drive. Clone it to a local disk. |
| Port 5173 or 7333 already in use | Close the old terminal, or use `PORT` for the server. |

### 10. Security notes

- The compile server listens on `127.0.0.1` only, so nothing outside your computer can reach it.
- It only accepts requests from the page origins in `ORIGINS`.
- Shell escape is **off** (`-no-shell-escape`), so a `.tex` file cannot run commands.
- Project files are copied into a temporary work folder (`<temp>/texbrain-local/`) for each project.
  Delete that folder any time to start every build from scratch.

### What was added to the original project

| File | Purpose |
|------|---------|
| `local-compile/server.mjs` | the compile server: `/compile`, `/synctex/view`, `/synctex/edit`, `/health` |
| `local-compile/dev-all.mjs` | starts the server and the app together |
| `src/lib/compiler/local-compile.ts` | the app side: talks to the server, SyncTeX lookups |
| `src/lib/compiler/latex-engine.ts` | uses the local server first, the browser engine as fallback |
| `src/lib/ui/PdfViewer.svelte` | double-click on the PDF, highlight box |
| `src/routes/editor/+page.svelte` | Draft button, jump logic between PDF and editor |

## Running locally (original, browser engine only)

```bash
git clone https://github.com/swimmingbrain/texbrain.git
cd texbrain
pnpm install
pnpm dev
```

Open `http://localhost:5173` in Chrome or Edge.

## Browser support

Full functionality requires the File System Access API, which is available in Chromium-based browsers (Chrome, Edge, Arc, Brave, Opera). Firefox and Safari can still use the editor with the virtual filesystem fallback, but won't be able to read/write directly to local folders.

## Contributing

There is no formal process. Fork, change, open a pull request. [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) has the layout of the code and what kind of help matters most right now.

## License

MIT

Built by [Braian Plaku](https://swimmingbrain.dev)
