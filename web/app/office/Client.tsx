"use client";
import dynamic from "next/dynamic";
const Office = dynamic(() => import("./Office"), {
  ssr: false,
  loading: () => (
    <p className="py-10" role="status">
      운영실을 불러오는 중…
    </p>
  ),
});
export default Office;
