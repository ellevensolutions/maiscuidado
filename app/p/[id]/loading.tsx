/** Aparece na hora em que se toca no menu, enquanto a página carrega. */
export default function Loading() {
  return (
    <div className="mx-auto max-w-3xl animate-pulse space-y-4 px-4 pb-28 pt-4" aria-busy="true" aria-label="Carregando">
      <div className="h-8 w-2/3 rounded-lg bg-stone-200" />
      <div className="h-28 rounded-2xl bg-stone-200/80" />
      <div className="h-20 rounded-2xl bg-stone-200/70" />
      <div className="h-20 rounded-2xl bg-stone-200/60" />
    </div>
  );
}
