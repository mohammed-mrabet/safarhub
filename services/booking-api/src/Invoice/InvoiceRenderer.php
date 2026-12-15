<?php

declare(strict_types=1);

namespace App\Invoice;

use App\Entity\Booking;
use Dompdf\Dompdf;
use Dompdf\Options;

/**
 * PDF invoice of a paid booking. Every value is escaped: guest names and
 * special requests are user input. Remote resources are disabled, so a
 * crafted value can never make the renderer fetch a URL (no SSRF).
 */
final class InvoiceRenderer
{
    public function render(Booking $b): string
    {
        $options = new Options();
        $options->setIsRemoteEnabled(false);
        $options->setIsPhpEnabled(false);
        $options->setIsJavascriptEnabled(false);
        $options->setDefaultFont('DejaVu Sans'); // covers accented Latin letters
        $options->setChroot([sys_get_temp_dir()]);

        $dompdf = new Dompdf($options);
        $dompdf->loadHtml($this->html($b), 'UTF-8');
        $dompdf->setPaper('A4');
        $dompdf->render();

        return (string) $dompdf->output();
    }

    public function html(Booking $b): string
    {
        $e = static fn (?string $v) => htmlspecialchars((string) $v, \ENT_QUOTES | \ENT_SUBSTITUTE, 'UTF-8');
        $mad = static fn (int $c) => number_format($c / 100, 2, ',', ' ').' MAD';
        $lines = [];
        if ($b->isStay()) {
            $perNight = $b->getPriceBreakdown()['nights'] ?? [];
            foreach (\is_array($perNight) ? $perNight : [] as $night => $price) {
                $lines[] = [\sprintf('Nuit du %s × %d chambre(s)', (new \DateTimeImmutable((string) $night))->format('d/m/Y'), $b->getUnits()), (int) $price * $b->getUnits()];
            }
        } else {
            $p = $b->getPriceBreakdown();
            $lines[] = [\sprintf('%d adulte(s) × %s', $b->getAdults(), $mad((int) ($p['priceAdult'] ?? 0))), $b->getAdults() * (int) ($p['priceAdult'] ?? 0)];
            if ($b->getChildren() > 0) {
                $lines[] = [\sprintf('%d enfant(s) × %s', $b->getChildren(), $mad((int) ($p['priceChild'] ?? 0))), $b->getChildren() * (int) ($p['priceChild'] ?? 0)];
            }
        }
        if ($b->getDiscount() > 0) {
            $lines[] = ['Code promo '.$b->getPromoCode(), -$b->getDiscount()];
        }
        if ($b->getTouristTax() > 0) {
            $lines[] = ['Taxe de séjour', $b->getTouristTax()];
        }
        $rows = implode('', array_map(static fn (array $l) => '<tr><td>'.$e($l[0]).'</td><td class="n">'.$e($mad($l[1])).'</td></tr>', $lines));
        $refund = null !== $b->getRefundAmount() && $b->getRefundAmount() > 0
            ? '<p><strong>Remboursé :</strong> '.$e($mad($b->getRefundAmount())).' le '.$e($b->getCancelledAt()?->format('d/m/Y')).'</p>' : '';
        $dates = $b->isStay()
            ? 'Du '.$e($b->getCheckIn()?->format('d/m/Y')).' au '.$e($b->getCheckOut()?->format('d/m/Y'))
            : 'Le '.$e($b->getStartsAt()->setTimezone(new \DateTimeZone('Africa/Casablanca'))->format('d/m/Y à H:i'));

        return <<<HTML
            <!doctype html><html lang="fr"><head><meta charset="utf-8"><style>
              body { font-family: 'DejaVu Sans', sans-serif; font-size: 11px; color: #22201c; }
              h1 { font-size: 20px; color: #a8461f; margin: 0 0 4px; }
              .muted { color: #5c5650; }
              table { width: 100%; border-collapse: collapse; margin-top: 16px; }
              td, th { padding: 7px 6px; border-bottom: 1px solid #e7dfd3; text-align: left; }
              .n { text-align: right; white-space: nowrap; }
              .total td { font-weight: bold; font-size: 13px; border-top: 2px solid #22201c; }
              .demo { margin-top: 28px; padding: 8px; background: #f6e4da; color: #a8461f; }
            </style></head><body>
              <h1>Facture {$e($b->getReference())}</h1>
              <p class="muted">SafarHub — émise le {$e($b->getPaidAt()?->format('d/m/Y'))}</p>
              <p><strong>Client :</strong> {$e($b->getGuestName())}<br><strong>Prestation :</strong> {$e($b->itemTitle('fr'))}<br>{$dates}</p>
              <table><thead><tr><th>Désignation</th><th class="n">Montant</th></tr></thead><tbody>{$rows}
                <tr class="total"><td>Total payé</td><td class="n">{$e($mad($b->getTotal()))}</td></tr>
              </tbody></table>
              <p class="muted">Paiement par carte, référence {$e($b->getPaymentId())}.</p>
              {$refund}
              <p class="demo">Projet de démonstration : établissement et montants fictifs, ce document n'a aucune valeur comptable.</p>
            </body></html>
            HTML;
    }
}
