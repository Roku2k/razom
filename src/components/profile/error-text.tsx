/** An error under its field, or above the main button. The field points to it by `id`. */
export function ErrorText({ id, text }: { id: string; text: string | undefined }) {
  if (!text) return null;
  return (
    <p id={id} role="alert" className="mt-2 text-[13px] font-semibold text-danger">
      {text}
    </p>
  );
}
