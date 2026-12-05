import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronDown, FileCode2, Folder } from 'lucide-react';
import Logo from '../../components/common/Logo';
import ThemeSwitcher from '../../components/common/ThemeSwitcher';
import { COLLAB_INK } from '../../utils/collabColors';

const PEOPLE = {
  alice: { name: 'alice', color: '#7FB2E5' },
  ravi: { name: 'ravi', color: '#E5806F' }
};

// A remote collaborator's caret with their name flag, as it appears in the editor.
function RemoteCaret({ who, typing = false }) {
  const p = PEOPLE[who];
  return (
    <span className="relative inline-block w-0 align-baseline">
      <span className="absolute -top-[2px] left-0 h-[1.35em] w-[2px]" style={{ backgroundColor: p.color }} />
      <span
        className="absolute bottom-[1.2em] left-0 whitespace-nowrap rounded-[2px] rounded-bl-none px-1 font-mono text-[10px] leading-[14px] font-medium"
        style={{ backgroundColor: p.color, color: COLLAB_INK }}
      >
        {p.name}
        {typing && <span className="opacity-60"> ·</span>}
      </span>
    </span>
  );
}

const K = ({ children }) => <span className="text-syn-keyword">{children}</span>;
const S = ({ children }) => <span className="text-syn-string">{children}</span>;
const C = ({ children }) => <span className="text-syn-comment italic">{children}</span>;
const N = ({ children }) => <span className="text-syn-number">{children}</span>;

function EditorSpecimen() {
  const lines = [
    <><K>import</K> {'{'} createServer {'}'} <K>from</K> <S>'node:http'</S>;</>,
    <></>,
    <><K>const</K> rooms = <K>new</K> Map();</>,
    <></>,
    <><K>export function</K> join(<RemoteCaret who="alice" />room, user) {'{'}</>,
    <>  <C>// one shared doc per room, merged conflict-free</C></>,
    <>  <K>const</K> peers = rooms.get(room) ?? <K>new</K> Set();</>,
    <>  peers.add(user);</>,
    <>  rooms.set(room, peers);</>,
    <>  <K>return</K> peers.size;</>,
    <>{'}'}</>,
    <></>,
    <>createServer().listen(<N>3000</N><RemoteCaret who="ravi" typing />);</>
  ];

  return (
    <div className="rounded-surface border border-border-strong bg-bg-editor overflow-hidden text-left shadow-specimen">
      {/* chrome */}
      <div className="h-9 flex items-center justify-between border-b border-border bg-bg-main px-3">
        <div className="flex items-center gap-2 font-mono text-2xs text-text-faint">
          <span className="text-text-muted">study-group</span>
          <span>/</span>
          <span className="text-text-main">rooms.js</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden sm:inline-flex items-center gap-1.5 font-mono text-2xs text-text-faint">
            <span className="w-1.5 h-1.5 rounded-full bg-success" /> synced
          </span>
          <div className="flex -space-x-1">
            {Object.values(PEOPLE).map((p) => (
              <span
                key={p.name}
                className="w-5 h-5 rounded-[3px] ring-2 ring-bg-main flex items-center justify-center font-mono text-[9px] font-semibold"
                style={{ backgroundColor: p.color, color: COLLAB_INK }}
              >
                {p.name[0].toUpperCase()}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="flex">
        {/* file tree */}
        <div className="hidden md:block w-40 shrink-0 border-r border-border bg-bg-card py-2 font-mono text-[11.5px] text-text-muted">
          <p className="flex items-center gap-1.5 px-3 py-1">
            <ChevronDown className="w-3 h-3" /> <Folder className="w-3.5 h-3.5 text-text-faint" /> src
          </p>
          <p className="flex items-center gap-1.5 pl-8 pr-3 py-1 bg-bg-raised text-text-main border-l-2 border-accent -ml-px">
            <FileCode2 className="w-3.5 h-3.5 text-accent-fg" /> rooms.js
          </p>
          <p className="flex items-center gap-1.5 pl-8 pr-3 py-1">
            <FileCode2 className="w-3.5 h-3.5 text-text-faint" /> socket.js
          </p>
          <p className="flex items-center gap-1.5 px-3 py-1 pl-[1.85rem]">
            <FileCode2 className="w-3.5 h-3.5 text-text-faint" /> package.json
          </p>
        </div>

        {/* code */}
        <div className="flex-1 min-w-0 overflow-x-auto py-3 font-mono text-[12.5px] leading-[1.75]">
          {lines.map((line, i) => (
            <div key={i} className={`flex pr-4 ${i === 12 ? 'bg-bg-card' : ''}`}>
              <span className="w-10 shrink-0 pr-3 text-right text-syn-lineno select-none tabular-nums">{i + 1}</span>
              <span className="whitespace-pre text-text-main">{line}</span>
            </div>
          ))}
        </div>
      </div>

      {/* console */}
      <div className="border-t border-border bg-bg-main px-4 py-2.5 font-mono text-[11.5px] leading-relaxed">
        <p className="text-text-faint">
          <span className="text-text-muted">$</span> node rooms.js
        </p>
        <p className="text-text-muted">
          listening on :3000 <span className="text-text-faint">·</span>{' '}
          <span className="text-success">exit 0</span> <span className="text-text-faint">in 41ms, sandboxed</span>
        </p>
      </div>
    </div>
  );
}

const FEATURES = [
  {
    key: 'live',
    title: 'One file, many hands',
    body: 'Edits merge through Yjs CRDTs over Socket.IO, so two people typing on the same line never overwrite each other. Every collaborator gets a named caret in their own colour.',
    aside: (
      <span className="inline-flex items-center gap-2">
        <span className="w-[2px] h-4" style={{ background: PEOPLE.alice.color }} />
        <span className="w-[2px] h-4" style={{ background: PEOPLE.ravi.color }} />
        <span className="w-[2px] h-4 bg-accent" />
      </span>
    )
  },
  {
    key: 'talk',
    title: 'Talk where the code is',
    body: 'Leave a comment on a file, reply in a thread, resolve it when it is fixed. Workspace chat sits beside the editor for everything else.',
    aside: <span className="font-mono text-2xs text-text-faint">rooms.js · 3 replies</span>
  },
  {
    key: 'history',
    title: 'Snapshots you can read',
    body: 'Save a named revision whenever the project is in a good state. Pick any two and compare them file by file in a split or unified diff, then restore if you need to.',
    aside: (
      <span className="font-mono text-2xs">
        <span className="text-success">+24</span> <span className="text-error">−7</span>
      </span>
    )
  },
  {
    key: 'run',
    title: 'Run it without leaving',
    body: 'Programs execute in an isolated container with CPU and memory limits. Feed stdin, watch stdout and stderr stream in, stop a runaway process.',
    aside: <span className="font-mono text-2xs text-text-faint">exit 0 · 41ms</span>
  },
  {
    key: 'roles',
    title: 'Invite the right people',
    body: 'Owners and admins invite collaborators by email and decide who can manage files and members. Anyone can step out of a workspace on their own.',
    aside: <span className="tag">owner · admin · member</span>
  }
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-bg-main text-text-main flex flex-col">
      <header className="border-b border-border">
        <div className="max-w-6xl mx-auto h-14 px-5 sm:px-8 flex items-center justify-between">
          <Logo />
          <nav className="flex items-center gap-1 sm:gap-2 text-[13px]">
            <ThemeSwitcher variant="icon" />
            <Link to="/login" className="px-3 h-8 inline-flex items-center rounded-[3px] text-text-muted hover:text-text-main transition-colors">
              Sign in
            </Link>
            <Link
              to="/register"
              className="px-3 h-8 inline-flex items-center rounded-surface bg-accent text-accent-ink font-medium hover:bg-accent-hover transition-colors"
            >
              Create account
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="max-w-6xl mx-auto px-5 sm:px-8 pt-14 pb-16 md:pt-20 md:pb-24 grid grid-cols-1 gap-12 lg:grid-cols-12 lg:gap-10 items-center">
          <div className="lg:col-span-5 min-w-0">
            <p className="font-mono text-xs text-text-faint mb-5">
              <span className="text-accent-fg">▍</span>a shared editor for people who build together
            </p>
            <h1 className="text-[2.15rem] leading-[1.1] sm:text-[2.75rem] font-semibold tracking-[-0.02em] text-text-main">
              Write the same file,
              <br />
              <span className="text-text-muted">at the same time.</span>
            </h1>
            <p className="mt-6 text-[15px] leading-7 text-text-muted max-w-md">
              CollabCode is a browser IDE where your team edits together with live cursors, discusses changes inline,
              compares revisions, and runs programs in a sandbox — without anyone emailing a zip file.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3">
              <Link
                to="/register"
                className="inline-flex items-center gap-2 h-11 px-5 rounded-surface bg-accent text-accent-ink text-sm font-medium hover:bg-accent-hover transition-colors"
              >
                Start a workspace <ArrowRight className="w-4 h-4" />
              </Link>
              <Link to="/login" className="text-sm text-text-muted hover:text-text-main underline underline-offset-4 decoration-border-strong hover:decoration-text-muted transition-colors">
                I already have an account
              </Link>
            </div>
          </div>

          <div className="lg:col-span-7 min-w-0">
            <EditorSpecimen />
          </div>
        </section>

        {/* Features as a ruled list, not a card grid */}
        <section className="border-t border-border">
          <div className="max-w-6xl mx-auto px-5 sm:px-8 py-16 md:py-24 grid grid-cols-1 gap-10 lg:grid-cols-12">
            <div className="lg:col-span-4">
              <div className="lg:sticky lg:top-10">
                <p className="label-mono mb-3">What's inside</p>
                <h2 className="text-2xl font-semibold tracking-[-0.01em] leading-snug max-w-xs">
                  Everything a small team needs around a shared file.
                </h2>
                <p className="mt-4 text-sm leading-6 text-text-muted max-w-xs">
                  No plugins to install, no local setup. Open a workspace and the editor, the conversation and the
                  history are already there.
                </p>
              </div>
            </div>

            <ol className="lg:col-span-8 border-t border-border">
              {FEATURES.map((f, i) => (
                <li key={f.key} className="grid grid-cols-[2.5rem_1fr] sm:grid-cols-[3rem_1fr_auto] gap-x-4 gap-y-2 py-7 border-b border-border">
                  <span className="font-mono text-xs text-text-faint pt-1 tabular-nums">{String(i + 1).padStart(2, '0')}</span>
                  <div>
                    <h3 className="text-base font-semibold text-text-main">{f.title}</h3>
                    <p className="mt-2 text-sm leading-6 text-text-muted max-w-lg">{f.body}</p>
                  </div>
                  <div className="col-start-2 sm:col-start-3 sm:pt-1.5 sm:text-right">{f.aside}</div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Closing line */}
        <section className="border-t border-border bg-bg-card">
          <div className="max-w-6xl mx-auto px-5 sm:px-8 py-14 flex flex-col md:flex-row md:items-end justify-between gap-8">
            <div>
              <p className="font-mono text-xs text-text-faint mb-3">$ collabcode new</p>
              <h2 className="text-2xl sm:text-[1.75rem] font-semibold tracking-[-0.01em] leading-tight max-w-xl">
                Create a workspace, invite people by email, start typing.
              </h2>
            </div>
            <Link
              to="/register"
              className="self-start md:self-auto inline-flex items-center gap-2 h-11 px-5 rounded-surface bg-accent text-accent-ink text-sm font-medium hover:bg-accent-hover transition-colors"
            >
              Create a free account <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 h-14 flex items-center justify-between text-xs text-text-faint">
          <span className="font-mono">© {new Date().getFullYear()} collabcode</span>
          <div className="flex gap-5">
            <Link to="/login" className="hover:text-text-main transition-colors">Sign in</Link>
            <Link to="/register" className="hover:text-text-main transition-colors">Create account</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
