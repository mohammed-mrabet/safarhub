import type { ReviewBlock } from '@/lib/api';
import { Locale } from '@/lib/i18n';
import { x } from '@/lib/i18n-extra';
import s from './Reviews.module.css';

const stars = (n: number) => '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n);

/** Rating, themes found by the review analysis, and the latest reviews with the property's replies. */
export function Reviews({ locale, block }: { locale: Locale; block?: ReviewBlock }) {
  const r = x(locale).reviews;
  const fmt = new Intl.DateTimeFormat({ fr: 'fr-MA', en: 'en-GB', ar: 'ar-MA' }[locale], { month: 'long', year: 'numeric', timeZone: 'Africa/Casablanca' });
  const number = new Intl.NumberFormat({ fr: 'fr-MA', en: 'en-GB', ar: 'ar-MA' }[locale], { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const aspects = Object.entries(block?.aspects ?? {}).filter(([, a]) => a.positive + a.negative > 0);

  return (
    <section className="stack" aria-labelledby="reviews">
      <h2 id="reviews">{r.title}</h2>
      {!block || block.count === 0 ? (
        <p className="muted">{r.none}</p>
      ) : (
        <>
          <div className={s.head}>
            <span className={s.score}>{number.format(block.average ?? 0)}</span>
            <span className="muted">{r.outOf} · {r.count(block.count)}</span>
          </div>
          {aspects.length > 0 && (
            <div className="card pad stack">
              <h3 style={{ margin: 0, fontSize: '1rem' }}>{r.themes}</h3>
              <ul className={s.aspects}>
                {aspects.map(([name, a]) => {
                  const total = a.positive + a.negative;
                  return (
                    <li key={name} className={s.aspect}>
                      <span>{r.aspects[name] ?? name}</span>
                      <span className="muted small">{r.mentions(a.positive, a.negative)}</span>
                      <span className={s.bar} aria-hidden="true">
                        {a.positive > 0 && <span className={s.pos} style={{ width: `${(a.positive / total) * 100}%` }} />}
                        {a.negative > 0 && <span className={s.neg} style={{ width: `${(a.negative / total) * 100}%` }} />}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <p className="small muted" style={{ margin: 0 }}>{r.themesNote}</p>
            </div>
          )}
          <ul className={s.list}>
            {block.latest.map((review) => (
              <li key={review.id} className="card pad">
                <div className="row">
                  <strong>{review.author}</strong>
                  <span className={s.stars} role="img" aria-label={r.stars(review.rating)}>{stars(review.rating)}</span>
                  <span className="spacer" />
                  <span className="muted small">{fmt.format(new Date(review.createdAt))}</span>
                </div>
                <p lang={review.locale} dir={review.locale === 'ar' ? 'rtl' : 'ltr'} style={{ margin: '8px 0 0' }}>{review.comment}</p>
                {review.reply && <p className={s.reply}><strong>{r.reply}</strong><br />{review.reply}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
