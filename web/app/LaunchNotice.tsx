import { Pause, Play, Sparkles } from "lucide-react";
import { useState } from "react";

export default function LaunchNotice() {
  const [paused, setPaused] = useState(false);
  return (
    <aside className="launch" aria-label="꼬마핏 출시 소식">
      <div className="wrap">
        <div className="launch-window">
          <div className="launch-track" style={{ animationPlayState: paused ? "paused" : "running" }}>
            {[0, 1, 2].map((index) => (
              <span key={index} aria-hidden={index !== 0}>
                <Sparkles size={16} aria-hidden="true" />
                <strong>꼬마핏 오픈!</strong>{" "}
                쑥쑥 크는 아이, 옷 고르기는 더 쉽게. 할인 소식부터 시작해요. 다음 기능도 기대해 주세요!
              </span>
            ))}
          </div>
        </div>
        <button aria-label={paused ? "출시 소식 재생" : "출시 소식 일시 정지"}
          onClick={() => setPaused(!paused)}>
          {paused ? <Play size={15} fill="currentColor" /> : <Pause size={15} fill="currentColor" />}
        </button>
      </div>
    </aside>
  );
}
