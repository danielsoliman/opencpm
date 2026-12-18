export const Clinic = ({ rows, request, question, followUp, answer, children }) => {
  const [file, setFile] = useState(false)
  const [terminal, setTerminal] = useState(false)
  const [selected, setSelected] = useState(null)
  const [playback, setPlayback] = useState("ready")
  const demo = useRef(null)
  const wordMs = 110
  const questionAt = 300
  const typingMs = 500
  const followUpAt = questionAt + typingMs + question.split(" ").length * wordMs + 450

  const answerAt = followUpAt + 1250
  const holdMs = 4000

  // The first message gives the start and excavation. The second supplies
  // the other durations. Reveal the finish as the assistant says January 20.
  const revealAt = {
    M1000: 100,
    A1010: 550,
    A1020: followUpAt + 180,
    A1030: followUpAt + 700,
    A1040: followUpAt + 1220,
    M1090: answerAt + typingMs + 3 * wordMs,
  }

  // The clinic runs from January 4 through 20. CSS grid lines start at 1.
  const firstDay = 4
  const lastDay = 20
  const detail = ({ id, start, finish, float }) => {
    const range = start === finish ? start : `${start}–${finish}`
    return `${id} · Jan ${range} · ${float}d total float`
  }

  const togglePlayback = () => {
    if (playback === "playing") {
      setPlayback("done")
    } else {
      setTerminal(false)
      setSelected(null)
      setPlayback("playing")
    }
  }

  useEffect(() => {
    if (playback !== "holding") return
    const timer = setTimeout(() => setPlayback("playing"), holdMs)
    return () => clearTimeout(timer)
  }, [playback])

  // Either pane can be the first one in view on a phone.
  useEffect(() => {
    if (playback !== "ready") return
    if (typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPlayback("done")
      return
    }
    if (typeof IntersectionObserver === "undefined") {
      setPlayback("playing")
      return
    }
    const threshold = 0.25
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.intersectionRatio >= threshold) setPlayback("playing")
    }, { threshold })
    observer.observe(demo.current)
    return () => observer.disconnect()
  }, [playback])

  const reply = (text, delay, last = false) => (
    <div className="cpm-reply" style={{ "--delay": delay + "ms" }}>
      <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
        <path d="M10 3C11 10 12 11 19 12C12 13 11 14 10 21C9 14 8 13 1 12C8 11 9 10 10 3ZM19 0Q19.5 4 23 4.5Q19.5 5 19 9Q18.5 5 15 4.5Q18.5 4 19 0Z"/>
      </svg>
      <div>
        <strong>AI assistant</strong>
        <p>
          <span className="sr-only">{text}</span>
          <span aria-hidden="true">
            {text.split(" ").map((word, i, words) => (
              <span
                key={i}
                className="cpm-word"
                style={{ "--word-delay": (delay + typingMs + i * wordMs) + "ms" }}
                onAnimationEnd={last && i === words.length - 1 ? () => setPlayback("holding") : undefined}
              >{word} </span>
            ))}
          </span>
        </p>
      </div>
    </div>
  )

  const workPlan = (
    <div className="cpm-input">
      <div className="cpm-toolbar">
        <div className="cpm-switch" role="group" aria-label="Clinic work plan">
          <button aria-pressed={!file} onClick={() => setFile(false)}>
            <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" fill="none" aria-hidden="true">
              <path d="M4 2h8a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7l-4 2.5V12a2 2 0 0 1-1-2V4a2 2 0 0 1 2-2Z"/>
            </svg>
            Demo chat
          </button>
          <button aria-pressed={file} onClick={() => { setFile(true); setPlayback("done") }}>Schedule file</button>
        </div>
        {!file && playback !== "ready" && (
          <button className="cpm-replay" onClick={togglePlayback}>
            {playback === "playing" ? "Skip" : (
              <>
                <svg width="14" height="14" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" aria-hidden="true">
                  <path d="M2 2v4h4M2.5 5.5a6 6 0 1 1 0 5"/>
                </svg>
                Replay
              </>
            )}
          </button>
        )}
      </div>
      <div hidden={file}>
        <div className="cpm-chat"
          style={{ "--word-ms": wordMs + "ms", "--typing-ms": typingMs + "ms" }}>
          <p className="cpm-prompt"><span className="sr-only">You: </span>{request}</p>
          {reply(question, questionAt)}
          <p className="cpm-prompt cpm-followup" style={{ "--delay": followUpAt + "ms" }}>
            <span className="sr-only">You: </span>{followUp}
          </p>
          {reply(answer, answerAt, true)}
        </div>
      </div>
      <div hidden={!file}>{children[0]}</div>
    </div>
  )

  const result = (
    <div className="cpm-result">
      <div className="cpm-toolbar">
        <div className="cpm-switch" role="group" aria-label="Clinic schedule view">
          <button aria-pressed={!terminal} onClick={() => setTerminal(false)}>
            <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M1 4h7M4 8h8m-5 4h8" />
            </svg>
            Gantt
          </button>
          <button aria-pressed={terminal} onClick={() => { setTerminal(true); setPlayback("done") }}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <path d="m2 3 5 5-5 5m6-1h6" />
            </svg>
            Terminal
          </button>
        </div>
        <span>January 2027</span>
      </div>
      {terminal ? children[1] : (
        <div className="cpm-chart" role="group" aria-label="Clinic Addition, January 2027">
          <div className="cpm-days" aria-hidden="true">
            {Array.from({ length: lastDay - firstDay + 1 }, (_, i) => (
              <span key={i} className={[9, 10, 16, 17, 18].includes(i + firstDay) ? "cpm-off" : ""}>{i + firstDay}</span>
            ))}
          </div>
          {rows.map(row => (
            <button
              className="cpm-row"
              key={row.id}
              data-id={row.id}
              style={{ "--reveal-at": revealAt[row.id] + "ms" }}
              aria-label={row.name + " · " + detail(row)}
              aria-pressed={selected?.id === row.id}
              onClick={() => { setSelected(selected?.id === row.id ? null : row); setPlayback("done") }}
            >
              <span
                className={row.start === row.finish ? "cpm-milestone" : row.float ? "cpm-bar cpm-float" : "cpm-bar"}
                style={{ gridColumn: `${row.start - firstDay + 1} / ${row.finish - firstDay + 2}` }}
              >
                <span className={row.finish === lastDay ? "cpm-end" : ""}>{row.name}</span>
              </span>
            </button>
          ))}
          <div className="cpm-key" aria-live="polite">
            {selected ? detail(selected) : (
              <>
                <span>Critical path</span>
                <span>1d float</span>
                <span>Milestone</span>
                <small className="cpm-hint">Select an activity</small>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )

  return (
    <div className="cpm-demo" data-playback={playback} ref={demo}>
      {workPlan}
      {result}
    </div>
  )
}
