export const categories = ["제휴 문의", "버그 리포트", "기능 개선", "기타"];

export function validContact(value: string) {
  return (
    value.length <= 254 &&
    (!value ||
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ||
      (/^\+?[0-9 ()-]+$/.test(value) &&
        /^\d{8,15}$/.test(value.replace(/\D/g, ""))))
  );
}
