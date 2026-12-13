
import { ArrowUpRight, BookOpen, Globe2, Newspaper } from 'lucide-react'

const starters = [
  { icon: Globe2, label: 'Market landscape', prompt: 'Compare the leading tools for a distributed product team' },
  { icon: BookOpen, label: 'Evidence review', prompt: 'What does recent research say about sleep and memory?' },
  { icon: Newspaper, label: 'Current events', prompt: 'Summarize the latest developments in renewable energy storage' },
]

function WelcomeScreen({ onSuggest }) {
  return (
    <div className="welcome-screen mx-auto flex h-full w-full max-w-3xl flex-col justify-center px-2 pb-10">
      <p className="mb-3 text-xs font-semibold uppercase tracking-[.14em] text-blue-700">Research workspace</p>
      <h2 className="mb-3 max-w-xl text-3xl font-semibold tracking-[-.035em] text-gray-950 sm:text-[40px]">
        Start with a question.
      </h2>
      <p className="max-w-lg text-sm leading-6 text-gray-500">
        Get a direct answer, or open a deeper investigation with a reviewable plan, live research activity, and cited sources.
      </p>
      <div className="mt-10 grid gap-3 sm:grid-cols-3">
        {starters.map(({ icon: Icon, label, prompt }) => (
          <button key={label} type="button" onClick={() => onSuggest?.(prompt)} className="starter-card group rounded-xl border p-4 text-left transition">
            <span className="mb-5 flex items-center justify-between text-gray-500"><Icon size={17} strokeWidth={1.7} /><ArrowUpRight size={15} className="opacity-0 transition group-hover:opacity-100" /></span>
            <span className="block text-xs font-semibold text-gray-800">{label}</span>
            <span className="mt-1.5 block text-xs leading-5 text-gray-500">{prompt}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

export default WelcomeScreen
