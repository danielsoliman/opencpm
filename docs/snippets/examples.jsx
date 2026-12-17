export const Examples = ({ name, pasteInto, openIn = [], examples, aside, children }) => {
  const [shown, setShown] = useState(0)
  const [copied, setCopied] = useState(false)
  const visuals = children ? [].concat(children).filter(child => typeof child !== "string") : []
  const { about, prompt } = examples[shown]
  const chats = {
    Claude: "https://claude.ai/code?prompt=",
    ChatGPT: "https://chatgpt.com/?q=",
  }

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  const show = index => {
    setShown(index)
    setCopied(false)
  }
  const copy = () => navigator.clipboard.writeText(prompt).then(() => setCopied(true))

  return (
    <>
      <div className="cpm-tabs" role="group" aria-label={name}>
        {examples.map(({ label }, i) => (
          <button key={label} aria-pressed={shown === i} onClick={() => show(i)}>{label}</button>
        ))}
      </div>
      <p className="cpm-about">{about}</p>
      <div className="cpm-aside">
        {aside}
        {visuals.map((visual, i) => (
          <div className="cpm-visual" key={examples[i].label} aria-hidden={shown !== i}>{visual}</div>
        ))}
      </div>
      <div className="cpm-examples">
        <div className="cpm-composer">
          <div className="cpm-ask">
            {examples.map((example, i) => (
              <p key={example.label} aria-hidden={shown !== i}>{example.prompt}</p>
            ))}
          </div>
          <div className="cpm-send">
            {pasteInto && <span>{pasteInto}</span>}
            {openIn.map(chat => (
              <a key={chat} href={chats[chat] + encodeURIComponent(prompt)} target="_blank" rel="noreferrer">
                Open in {chat}
                <svg width="16" height="16" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">
                  <path d="M200,64V168a8,8,0,0,1-16,0V83.31L69.66,197.66a8,8,0,0,1-11.32-11.32L172.69,72H88a8,8,0,0,1,0-16H192A8,8,0,0,1,200,64Z" />
                </svg>
              </a>
            ))}
            <button className="cpm-copy" onClick={copy} aria-live="polite">
              <svg width="16" height="16" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">
                {copied ? (
                  <path d="M229.66,77.66l-128,128a8,8,0,0,1-11.32,0l-56-56a8,8,0,0,1,11.32-11.32L96,188.69,218.34,66.34a8,8,0,0,1,11.32,11.32Z" />
                ) : (
                  <path d="M216,32H88a8,8,0,0,0-8,8V80H40a8,8,0,0,0-8,8V216a8,8,0,0,0,8,8H168a8,8,0,0,0,8-8V176h40a8,8,0,0,0,8-8V40A8,8,0,0,0,216,32ZM160,208H48V96H160Zm48-48H176V88a8,8,0,0,0-8-8H96V48H208Z" />
                )}
              </svg>
              {copied ? "Copied" : "Copy prompt"}
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
