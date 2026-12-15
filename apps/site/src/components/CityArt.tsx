import s from './CityArt.module.css';

/** Decorative colour block per city (no photos in this demo: nothing to license). */
const PALETTES: Record<string, [string, string]> = {
  marrakech: ['#c0532b', '#e7a35c'],
  'fès': ['#1f5f6b', '#6fb3a8'],
  fes: ['#1f5f6b', '#6fb3a8'],
  chefchaouen: ['#2f5fb3', '#8fb4ec'],
  essaouira: ['#1b6c8f', '#f0d9a7'],
  merzouga: ['#c9772b', '#f3c879'],
  agadir: ['#1e7a6f', '#f4c27a'],
};

export function CityArt({ city, label, tall = false }: { city: string; label?: string; tall?: boolean }) {
  const [a, b] = PALETTES[city.toLowerCase()] ?? ['#6b4b3e', '#d8b48c'];
  return (
    <div className={`${s.art} ${tall ? s.tall : ''}`} style={{ background: `linear-gradient(135deg, ${a}, ${b})` }} aria-hidden={label ? undefined : true}>
      <div className={s.pattern} />
      {label && <span className={s.label}>{label}</span>}
    </div>
  );
}
