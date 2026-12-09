import { useEffect, useState } from "react";
import "./App.css";
import { DRAFT_KEY, LiveSheet, SourceSheet, countZi, loadDraft } from "./editor";

type KernelReport = {
  ok: boolean;
  pin: string;
  error?: string;
};

type Mode = "live" | "source";

export default function App() {
  const [text, setText] = useState(loadDraft);
  const [mode, setMode] = useState<Mode>("live");
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const [report, setReport] = useState<KernelReport | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(DRAFT_KEY, text);
      } catch {
        // 存不下就只留在这扇窗口里。
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [text]);

  useEffect(() => {
    let alive = true;
    const doctor = window.shasha?.kernelDoctor;
    if (!doctor) return;
    doctor()
      .then((raw) => {
        if (!alive) return;
        setReport(JSON.parse(raw) as KernelReport);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      alive = false;
    };
  }, []);

  const kernelFault = error || (report && !report.ok ? report.error || "内核未通过" : "");

  return (
    <div className="desk">
      <header className="bar">
        <p className="mark">Shasha Writer</p>
        <div className="modes" role="group" aria-label="编辑方式">
          <button type="button" aria-pressed={mode === "live"} onClick={() => setMode("live")}>
            实时预览
          </button>
          <button type="button" aria-pressed={mode === "source"} onClick={() => setMode("source")}>
            源码
          </button>
        </div>
        <p className="count">
          {countZi(text).toLocaleString("zh-CN")}
          <span> 字</span>
        </p>
      </header>
      {kernelFault ? <p className="fault">{kernelFault}</p> : null}
      <div className="stage">
        {mode === "live" ? (
          <LiveSheet
            key="live"
            value={text}
            onChange={setText}
            onSelect={setRange}
            initialRange={range}
          />
        ) : (
          <SourceSheet
            key="source"
            value={text}
            onChange={setText}
            onSelect={setRange}
            initialRange={range}
          />
        )}
      </div>
    </div>
  );
}
