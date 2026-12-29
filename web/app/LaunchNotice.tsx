import { Sparkles } from "lucide-react";

export default function LaunchNotice() {
  return (
    <aside className="launch" aria-label="꼬마핏 출시 소식">
      <Sparkles size={16} aria-hidden="true" />
      <strong>꼬마핏 오픈!</strong> 할인 소식 알림부터 시작합니다.
    </aside>
  );
}
