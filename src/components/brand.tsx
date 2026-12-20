/** Fictional brand mark. LifeCore is not a real insurer. */
export function Brand() {
  return (
    <span className="inline-flex items-center gap-2 font-semibold text-brand-900">
      <span aria-hidden className="grid size-7 place-items-center rounded-md bg-brand-600 text-sm text-white">
        LC
      </span>
      LifeCore Claims
    </span>
  );
}
