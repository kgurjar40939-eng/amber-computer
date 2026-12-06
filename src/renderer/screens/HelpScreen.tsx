import { ExternalLink } from 'lucide-react'
import type { ReactNode } from 'react'
import type { ScreenId } from '@shared/types'
import { PageHead } from '../components/ui'
import { useStore } from '../store'

function Link({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault()
        void window.amber.app.openExternal(href)
      }}
    >
      {children}
      <ExternalLink size={12} aria-hidden style={{ marginLeft: 3, verticalAlign: '-1px' }} />
    </a>
  )
}

function Go({ to, children }: { to: ScreenId; children: ReactNode }) {
  const setScreen = useStore((s) => s.setScreen)
  return (
    <button type="button" className="inline-link" onClick={() => setScreen(to)}>
      {children}
    </button>
  )
}

function Guide({ title, summary, children, open }: { title: string; summary: string; children: ReactNode; open?: boolean }) {
  return (
    <details className="guide" open={open}>
      <summary>
        <span>
          <strong>{title}</strong>
          <span className="muted small">{summary}</span>
        </span>
      </summary>
      <div className="guide-body">{children}</div>
    </details>
  )
}

export function HelpScreen() {
  return (
    <div className="page">
      <PageHead title="Help" hint="Step-by-step guides for setting things up. Websites change their layout now and then, so a button may be named slightly differently." />

      <section className="card">
        <h2>Online AI keys</h2>
        <p className="muted small">
          An API key is a long password that lets Amber use an online AI service on your account. These three services have free plans. Keep your key private, like a
          password.
        </p>

        <Guide title="OpenRouter" summary="Free models from several companies, one key" open>
          <ol>
            <li>
              Open <Link href="https://openrouter.ai">openrouter.ai</Link> and sign in (Google, GitHub or email all work).
            </li>
            <li>Click your profile picture in the top right, then <strong>Keys</strong>.</li>
            <li>
              Click <strong>Create key</strong>, name it <em>Amber</em>, and leave the credit limit empty.
            </li>
            <li>
              Copy the key. It starts with <code>sk-or-</code>. You only see it once, so paste it into Amber straight away.
            </li>
            <li>
              In Amber, open <Go to="models">Settings › AI models</Go>, scroll to Services, open <strong>OpenRouter</strong>, paste the key and press{' '}
              <strong>Save key</strong>.
            </li>
            <li>
              Press <strong>Show models</strong> and pick one marked <em>(free)</em>. Then follow “Turn on online AI” below.
            </li>
          </ol>
          <p className="muted small">The free plan allows about 50 messages a day. When they run out, Amber answers on this computer until the next day.</p>
        </Guide>

        <Guide title="Google Gemini" summary="Google’s models, free with a Google account">
          <ol>
            <li>
              Open <Link href="https://aistudio.google.com">aistudio.google.com</Link> and sign in with your Google account.
            </li>
            <li>
              Click <strong>Get API key</strong>, then <strong>Create API key</strong>.
            </li>
            <li>
              Copy the key. It starts with <code>AIza</code>.
            </li>
            <li>
              In Amber, open <Go to="models">Settings › AI models</Go>, open <strong>Google Gemini</strong> under Services, paste the key and press{' '}
              <strong>Save key</strong>.
            </li>
            <li>
              Turn on <strong>My account is on the free plan</strong>. Only do this if you never added a payment method to Google AI Studio.
            </li>
          </ol>
          <p className="muted small">On the free plan, Google may use your conversations to improve its products.</p>
        </Guide>

        <Guide title="Groq" summary="Very fast answers from open models">
          <ol>
            <li>
              Open <Link href="https://console.groq.com">console.groq.com</Link> and sign in.
            </li>
            <li>
              Click <strong>API Keys</strong>, then <strong>Create API Key</strong>, and name it <em>Amber</em>.
            </li>
            <li>
              Copy the key. It starts with <code>gsk_</code>.
            </li>
            <li>
              In Amber, open <Go to="models">Settings › AI models</Go>, open <strong>Groq</strong> under Services, paste the key and press <strong>Save key</strong>.
            </li>
            <li>
              Turn on <strong>My account is on the free plan</strong>.
            </li>
          </ol>
        </Guide>

        <Guide title="Tavily (for web search)" summary="Optional: more reliable web search, free up to 1,000 searches a month">
          <ol>
            <li>
              Open <Link href="https://app.tavily.com">app.tavily.com</Link> and sign up (Google or email).
            </li>
            <li>
              Your API key is shown on the overview page. It starts with <code>tvly-</code>. Copy it.
            </li>
            <li>
              In Amber, open <Go to="models">Settings › AI models</Go>, scroll to Web search, choose <strong>Tavily</strong>, paste the key and press{' '}
              <strong>Save key</strong>.
            </li>
          </ol>
          <p className="muted small">Without a key, Amber searches DuckDuckGo, which needs no account.</p>
        </Guide>

        <Guide title="Turn on online AI" summary="After you saved a key">
          <ol>
            <li>
              In <Go to="models">Settings › AI models</Go>, under Online AI, set <strong>Use online AI</strong> to <strong>When available</strong>.
            </li>
            <li>
              Set <strong>Service to use</strong> to the service you just set up.
            </li>
            <li>
              Open the service under Services and make sure <strong>Use this service</strong> is on. Press <strong>Test connection</strong> to check the key.
            </li>
            <li>Start a new chat. The model button in the message box now shows the online service.</li>
          </ol>
          <p className="muted small">Leave Free AI only switched on and Amber will never use a service that could charge you.</p>
        </Guide>
      </section>

      <section className="card">
        <h2>On this computer</h2>

        <Guide title="Install Ollama and a model" summary="Needed for Amber to answer offline">
          <ol>
            <li>
              Open <Link href="https://ollama.com/download">ollama.com/download</Link> and download Ollama for Windows.
            </li>
            <li>Run the installer and follow its steps.</li>
            <li>
              In Amber, open <Go to="models">Settings › AI models</Go>. If it says Ollama is not running, press <strong>Start Ollama</strong>.
            </li>
            <li>
              Open <strong>Download more models</strong> and download <strong>qwen2.5:3b</strong> (1.9 GB). It runs well on this laptop.
            </li>
          </ol>
        </Guide>

        <Guide title="Voice chat" summary="Talk to Amber and hear the answer">
          <ol>
            <li>
              Open <Go to="voice">Settings › Voice</Go> and press <strong>Download</strong> (about 185 MB, one time).
            </li>
            <li>In a chat, press the sound-wave button next to the microphone.</li>
            <li>If Windows asks, allow Amber to use the microphone.</li>
            <li>Speak, then pause. Amber sends what you said and reads the answer aloud.</li>
          </ol>
          <p className="muted small">
            For Hindi replies, add a Hindi voice in Windows: Settings › Time &amp; language › Speech › Add voices.
          </p>
        </Guide>

        <Guide title="Connect your Obsidian notes" summary="Let Amber answer from your notes">
          <ol>
            <li>
              Open <Go to="obsidian">Notes</Go> and press <strong>Choose vault folder</strong>.
            </li>
            <li>Pick the folder that holds your notes (the one Obsidian opens). Obsidian itself does not need to be running.</li>
            <li>Wait until it shows how many notes it found.</li>
            <li>Ask a question in chat. The notes Amber used appear under its answer; click one to open it in Obsidian.</li>
          </ol>
        </Guide>

        <Guide title="Let Amber read your files" summary="Summaries and questions about documents">
          <ol>
            <li>
              Open <Go to="files">Files</Go> and press <strong>Choose a folder</strong>, for example Documents\Work.
            </li>
            <li>Click a file to read it, then press <strong>Summarise</strong> or <strong>Ask about it in chat</strong>.</li>
            <li>In any chat you can also press + › Attach files.</li>
          </ol>
          <p className="muted small">Amber only reads. It never changes or deletes your files, and system folders can never be chosen.</p>
        </Guide>

        <Guide title="Quick chat from any app" summary="A small Amber window on a keyboard shortcut">
          <ol>
            <li>Press Ctrl + Alt + Space anywhere in Windows (Amber must be running, even just in the tray).</li>
            <li>Type your question and press Enter. Press Esc to close the window.</li>
            <li>To continue in the full app, press the expand button in the quick window.</li>
          </ol>
          <p className="muted small">
            Change or turn off the shortcut in <Go to="settings">Settings › General</Go>.
          </p>
        </Guide>

        <Guide title="Projects" summary="Chats that share instructions and documents">
          <ol>
            <li>
              Open <Go to="projects">Projects</Go> and press <strong>New project</strong>, for example “Exam revision”.
            </li>
            <li>Write instructions for Amber, such as the subject and how you want answers explained.</li>
            <li>Add documents (notes, slides, PDFs). Every chat in the project can answer from them.</li>
            <li>
              Press <strong>New chat in this project</strong>.
            </li>
          </ol>
        </Guide>

        <Guide title="Documents and dictation" summary="Attach Word, PowerPoint, Excel or PDF files, or speak instead of typing">
          <ol>
            <li>In a chat, press + › Attach files, or drag files onto the chat.</li>
            <li>Ask about them. Amber answers from the relevant parts and shows the page, slide or rows it used.</li>
            <li>To dictate, press the microphone, speak, then pause. Your words appear in the message box to edit before sending.</li>
          </ol>
        </Guide>

        <Guide title="Study mode" summary="A tutor that teaches step by step and quizzes you">
          <ol>
            <li>In a chat, press + › Study mode. A Study mode label appears above the message box.</li>
            <li>Ask about a topic, or attach your notes and say “Quiz me on my files” or “Make flashcards from my files”.</li>
            <li>Amber gives hints before answers, asks one question at a time and tells you what to revise.</li>
            <li>Press the × on the label to turn it off.</li>
          </ol>
        </Guide>

        <Guide title="Ask about a photo" summary="A photo of a question, a screenshot or a diagram">
          <ol>
            <li>
              Open <Go to="models">Settings › AI models</Go> and download a model that understands images, such as <strong>gemma3:4b</strong> (3.4 GB). Choose it
              in the message box.
            </li>
            <li>Press + › Attach files and pick a picture, drag it onto the chat, or paste a screenshot with Ctrl + V.</li>
            <li>Type your question, or just send the picture.</li>
          </ol>
          <p className="muted small">Pictures stay on this computer unless you allow sharing them with online AI in Settings › AI models.</p>
        </Guide>

        <Guide title="Save a chat as PDF or Word" summary="Keep answers for revision or share them">
          <ol>
            <li>
              In a chat, press + › Export this chat, or press the download button next to a chat on the <Go to="history">Chats</Go> page.
            </li>
            <li>Under “Save as type”, pick PDF, Word document or Markdown, then press Save.</li>
          </ol>
          <p className="muted small">Formulas, tables and code keep their layout in the PDF.</p>
        </Guide>

        <Guide title="Saved prompts" summary="Type / to reuse a request you make often">
          <ol>
            <li>In the message box (in a chat or the quick chat), type / at the very start.</li>
            <li>Keep typing to narrow the list, or use the arrow keys. Press Enter to put the prompt in the box.</li>
            <li>The first blank, such as {'{topic}'}, is already selected: type over it, fill any other blanks, then send.</li>
            <li>
              To add your own, or change or delete one, open <Go to="agents">Agents</Go> › Saved prompts.
            </li>
          </ol>
          <p className="muted small">Esc closes the list without changing what you typed.</p>
        </Guide>

        <Guide title="Find in this chat" summary="Jump to a word in a long conversation">
          <ol>
            <li>In an open chat, press Ctrl + F.</li>
            <li>Type the word. Every match is marked, and the chat scrolls to the first one.</li>
            <li>Enter goes to the next match, Shift + Enter to the previous one. Esc closes the find bar.</li>
          </ol>
          <p className="muted small">
            To search all your chats instead, use the search box on the <Go to="history">Chats</Go> page.
          </p>
        </Guide>

        <Guide title="Star a reply" summary="Keep the answers you want to find again">
          <ol>
            <li>Under any reply from Amber, press the star.</li>
            <li>
              To see them all, open <Go to="history">Chats</Go> and choose Starred. Click one to open its chat at that reply.
            </li>
            <li>Press the star again (under the reply or in the Starred list) to remove it.</li>
          </ol>
        </Guide>

        <Guide title="Pin a chat" summary="Keep up to ten chats at the top">
          <ol>
            <li>
              Open <Go to="history">Chats</Go> and press the pin next to a chat.
            </li>
            <li>Pinned chats stay at the top of Chats and Recents, newest pin first, even when you use other chats.</li>
            <li>Press the pin again to unpin it. You can pin up to ten chats.</li>
          </ol>
        </Guide>

        <Guide title="Tag your chats" summary="Labels such as Physics or Job, to find chats by subject">
          <ol>
            <li>
              Open <Go to="history">Chats</Go> and press the tag button next to a chat.
            </li>
            <li>Tick an existing tag, or type a new one and press Add.</li>
            <li>To see only the chats with one tag, choose it in the “Any tag” list.</li>
            <li>Manage tags renames or deletes a tag. Deleting a tag never deletes the chats it was on.</li>
          </ol>
        </Guide>

        <Guide title="Archive a chat" summary="Tidy up without deleting anything">
          <ol>
            <li>
              Open <Go to="history">Chats</Go> and press the archive button next to a chat. It disappears from Recents and the main list.
            </li>
            <li>To find it again, choose Archived at the top of Chats. You can search there too.</li>
            <li>Press the restore button to bring it back.</li>
          </ol>
          <p className="muted small">Archiving a pinned chat unpins it. Nothing is deleted.</p>
        </Guide>

        <Guide title="Filter your chats" summary="Find a chat by when, which model, project or attachments">
          <ol>
            <li>
              Open <Go to="history">Chats</Go>. Under the search box, choose any of: a time (today, the last 7 or 30 days, or older), a tag, the model that
              answered, a project, or chats with documents or pictures.
            </li>
            <li>The choices work together and with the search box. Clear filters shows everything again.</li>
          </ol>
          <p className="muted small">The time is when the chat was last used.</p>
        </Guide>

        <Guide title="Work on many chats at once" summary="Move, tag, archive, export or delete several chats together">
          <ol>
            <li>
              Open <Go to="history">Chats</Go> and press Select. Tick the chats you want, or press Select all (it picks every chat in the list as it is
              filtered).
            </li>
            <li>Choose Move (to a project), Tag, Archive, Export or Delete in the bar above the list.</li>
            <li>Export asks for a folder and saves one Markdown file per chat. Files already in that folder are never replaced.</li>
            <li>Delete asks first and says exactly how many chats it will delete. Press Done when you have finished.</li>
          </ol>
        </Guide>

        <Guide title="Edit a message and keep both versions" summary="Try a question another way without losing the first answer">
          <ol>
            <li>Point at any message of yours and press the pencil. Change it and press Send.</li>
            <li>Amber answers the new version from that point. Everything that followed the old version is kept.</li>
            <li>Under the message, “‹ 2/2 ›” moves between the versions. The chat, its export and the search on Chats follow the version on screen.</li>
          </ol>
        </Guide>

        <Guide title="Rewrite a reply" summary="Shorter, simpler, more detail, in Hindi or in English">
          <ol>
            <li>Point at one of Amber’s replies and press the wand under it.</li>
            <li>Choose Shorter, Simpler, More detail, In Hindi or In English.</li>
            <li>The rewrite becomes a new version of that reply. “‹ 1/2 ›” under it brings back the first one.</li>
          </ol>
          <p className="muted small">Small models on this computer write Hindi less well than English; check important text.</p>
        </Guide>

        <Guide title="Temporary chat" summary="A chat that isn’t saved and doesn’t use your memories">
          <ol>
            <li>Press New chat, then turn on Temporary chat under the message box (before you send anything).</li>
            <li>Chat as usual. A dashed line above the message box reminds you the chat is temporary.</li>
            <li>To keep it after all, press + › Export this chat while it is still open.</li>
          </ol>
          <p className="muted small">
            Nothing from it is written to Amber’s data folder, it never appears in your chats, and Amber neither reads nor saves memories in it. It is gone
            when you open another chat or close Amber. Hermes can’t answer in a temporary chat, because Hermes keeps its own history.
          </p>
        </Guide>

        <Guide title="Install Hermes" summary="An agent that browses and uses tools">
          <ol>
            <li>Press the Windows key, type PowerShell and open it.</li>
            <li>
              Open the <Go to="hermes">Hermes</Go> page in Amber, press <strong>Copy command</strong>, paste it into PowerShell and press Enter.
            </li>
            <li>Wait for it to finish (it downloads over 1 GB).</li>
            <li>
              Back in Amber, press <strong>Check again</strong>, then <strong>Start</strong>.
            </li>
            <li>Pick Hermes agent from the model button in the message box.</li>
          </ol>
        </Guide>
      </section>
    </div>
  )
}
