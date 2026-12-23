"use client";
export default function ErrorPage() {
  return (
    <section className="empty">
      <h2>행사 정보를 불러오지 못했어요.</h2>
      <button onClick={() => location.reload()}>다시 시도</button>
    </section>
  );
}
