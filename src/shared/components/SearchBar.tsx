export function SearchBar() {
  return (
    <div className="fixed left-1/2 -translate-x-1/2 bottom-6 w-[min(600px,92vw)]">
      <div className="rounded-full border border-white/30 bg-white/10 backdrop-blur-md shadow-lg p-1">
        <div className="flex items-center gap-2 px-3">
          <input
            placeholder="Ask something"
            className="flex-1 bg-transparent h-10 outline-none text-white placeholder:text-white/70"
          />
          <button className="px-3 py-2 text-white/90 hover:text-white">➤</button>
        </div>
      </div>
    </div>
  )
}

