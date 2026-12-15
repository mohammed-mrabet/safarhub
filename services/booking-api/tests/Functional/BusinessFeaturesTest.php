<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Entity\PromoCode;

final class BusinessFeaturesTest extends ApiTestCase
{
    private function promo(string $code = 'RIAD10', int $percent = 10, int $max = 100, ?string $org = self::ORG, int $minNights = 1): void
    {
        $this->em->persist(new PromoCode($code, $org, $percent, new \DateTimeImmutable('2027-01-01'), new \DateTimeImmutable('2027-12-31'), $max, $minNights));
        $this->em->flush();
    }

    /** @return array<string, mixed> */
    private function bookWithCode(string $code, string $as = 'alice'): array
    {
        $type = $this->em->getRepository(\App\Entity\RoomType::class)->findOneBy([]);
        return (array) $this->api('POST', '/api/bookings/stays', [
            'roomTypeId' => $type->getId()->toRfc4122(), 'checkIn' => '2027-02-10', 'checkOut' => '2027-02-12',
            'adults' => 2, 'guestName' => 'Alice Traveller', 'guestEmail' => 'alice@example.com', 'promoCode' => $code,
        ], $as);
    }

    /** A completed stay, ready to be reviewed. */
    private function completedStay(string $as = 'alice'): array
    {
        $booking = $this->bookStay($this->property(), '2027-02-03', '2027-02-05', $as);
        $this->paymentSucceeded($booking['id'], $booking['total'], 'pay_'.$as);
        $this->travel('2027-02-03 15:00:00');
        $uri = '/api/partner/bookings/'.$booking['id'].'/transitions';
        $in = $this->api('POST', $uri, ['transition' => 'check_in', 'expectedVersion' => 2], 'partner');
        $this->travel('2027-02-05 10:00:00');
        $this->api('POST', $uri, ['transition' => 'check_out', 'expectedVersion' => $in['version']], 'partner');

        return $booking;
    }

    public function testAPromoCodeLowersTheAccommodationPriceButNotTheTouristTax(): void
    {
        $this->property(price: 80000);
        $this->promo('RIAD10', 10);
        $booking = $this->bookWithCode('riad10');
        self::assertSame(201, $this->httpStatus());
        self::assertSame('RIAD10', $booking['promoCode']);
        self::assertSame(16000, $booking['discount'], '10 % of 1 600 MAD');
        self::assertSame(160000 - 16000 + 10000, $booking['total']);
    }

    public function testInvalidCodesAllGetTheSameAnswer(): void
    {
        $this->property();
        $this->promo('OTHERHOTEL', 10, org: 'org-rival');
        $this->promo('LONGSTAY', 10, minNights: 5);
        $messages = [];
        foreach (['NOPE123', 'OTHERHOTEL', 'LONGSTAY'] as $code) {
            $messages[] = $this->bookWithCode($code)['errors']['promoCode'][0] ?? null;
            self::assertSame(422, $this->httpStatus(), $code);
        }
        self::assertCount(1, array_unique($messages));
        self::assertSame(0, $this->sold($this->em->getRepository(\App\Entity\RoomType::class)->findOneBy([]), '2027-02-10'), 'Nothing held');
    }

    public function testACodeWorksOncePerTravellerAndWithinItsLimit(): void
    {
        $this->property(units: 10);
        $this->promo('ONESHOT', 10, max: 2);
        $this->bookWithCode('ONESHOT', 'alice');
        self::assertSame(201, $this->httpStatus());
        $this->bookWithCode('ONESHOT', 'alice');
        self::assertSame(422, $this->httpStatus(), 'Once per traveller');
        $this->bookWithCode('ONESHOT', 'bob');
        self::assertSame(201, $this->httpStatus());
        $this->bookWithCode('ONESHOT', 'carol');
        self::assertSame(422, $this->httpStatus(), 'Limit of 2 reached');
    }

    public function testAnAbandonedBookingGivesTheCodeBack(): void
    {
        $this->property(units: 10);
        $this->promo('ONESHOT', 10, max: 1);
        $booking = $this->bookWithCode('ONESHOT', 'alice');
        $this->api('POST', '/api/bookings/'.$booking['id'].'/cancel');
        $this->bookWithCode('ONESHOT', 'alice');
        self::assertSame(201, $this->httpStatus(), 'Usable again: nothing was bought');
    }

    public function testPartnersManageTheirOwnCodes(): void
    {
        $created = $this->api('POST', '/api/partner/promo-codes', ['code' => 'summer27', 'percentOff' => 15, 'validFrom' => '2027-06-01', 'validUntil' => '2027-08-31'], 'partner');
        self::assertSame(201, $this->httpStatus());
        self::assertSame(['SUMMER27', self::ORG], [$created['code'], $created['orgId']]);
        $this->api('POST', '/api/partner/promo-codes', ['code' => 'SUMMER27', 'percentOff' => 5, 'validFrom' => '2027-06-01', 'validUntil' => '2027-08-31'], 'rival');
        self::assertSame(409, $this->httpStatus());
        $this->api('POST', '/api/partner/promo-codes', ['code' => 'HUGE', 'percentOff' => 90, 'validFrom' => '2027-06-01', 'validUntil' => '2027-08-31'], 'partner');
        self::assertSame(422, $this->httpStatus(), 'At most 50 %');
        self::assertSame([], $this->api('GET', '/api/partner/promo-codes', null, 'rival')['items']);
        $this->api('POST', '/api/partner/promo-codes/'.$created['id'].'/deactivate', null, 'rival');
        self::assertSame(404, $this->httpStatus());
        self::assertFalse($this->api('POST', '/api/partner/promo-codes/'.$created['id'].'/deactivate', null, 'partner')['active']);
    }

    public function testOnlyACompletedStayCanBeReviewedOnceAndTheTextGoesToTheAnalysis(): void
    {
        $upcoming = $this->bookStay($this->property());
        $this->api('POST', '/api/bookings/'.$upcoming['id'].'/review', ['rating' => 5, 'comment' => 'Je n\'y suis pas encore allé.']);
        self::assertSame(409, $this->httpStatus());

        $booking = $this->completedStay();
        $mine = static fn (array $list, string $id) => array_values(array_filter($list['items'], static fn ($b) => $b['id'] === $id))[0];
        self::assertTrue($mine($this->api('GET', '/api/bookings'), $booking['id'])['canReview']);
        self::assertFalse($mine($this->api('GET', '/api/bookings'), $upcoming['id'])['canReview']);
        $review = $this->api('POST', '/api/bookings/'.$booking['id'].'/review', ['rating' => 4, 'comment' => 'Chambre très propre, petit-déjeuner un peu juste.', 'locale' => 'fr']);
        self::assertSame(201, $this->httpStatus());
        self::assertSame('Alice T.', $review['author'], 'Never the full name');
        $listed = $mine($this->api('GET', '/api/bookings'), $booking['id']);
        self::assertFalse($listed['canReview']);
        self::assertSame(4, $listed['review']['rating']);
        $this->api('POST', '/api/bookings/'.$booking['id'].'/review', ['rating' => 1, 'comment' => 'Deuxième avis pour faire baisser la note.']);
        self::assertSame(409, $this->httpStatus());
        $this->api('POST', '/api/bookings/'.$booking['id'].'/review', ['rating' => 5, 'comment' => 'Pas ma réservation du tout.'], 'bob');
        self::assertSame(404, $this->httpStatus());

        $event = $this->lastEvent('review.submitted');
        self::assertSame('Chambre très propre, petit-déjeuner un peu juste.', $event['comment']);
        self::assertArrayNotHasKey('guestEmail', $event);
    }

    public function testTheAnalysisIsStoredValidatedAndSummarisedPerTheme(): void
    {
        $booking = $this->completedStay();
        $review = $this->api('POST', '/api/bookings/'.$booking['id'].'/review', ['rating' => 4, 'comment' => 'Chambre très propre, petit-déjeuner un peu juste.']);

        $this->api('PUT', '/api/internal/reviews/'.$review['id'].'/analysis', ['sentiment' => 0.4, 'label' => 'mixed'], 'payments');
        self::assertSame(403, $this->httpStatus(), 'The payments service cannot write analyses');
        $this->client->request('PUT', '/api/internal/reviews/'.$review['id'].'/analysis', [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_AUTHORIZATION' => 'Bearer '.self::token('svc:reviews', ['SERVICE_REVIEWS']),
        ], json_encode(['sentiment' => 0.4, 'label' => 'mixed', 'language' => 'fr', 'model' => 'lexicon-1.0',
            'aspects' => ['cleanliness' => 0.9, 'breakfast' => -0.5, 'teleportation' => 1, 'staff' => 7],
            'evidence' => ['cleanliness' => ['propre'], 'breakfast' => ['juste']]]));
        self::assertSame(204, $this->httpStatus());

        $insights = $this->api('GET', '/api/partner/reviews/insights', null, 'partner');
        self::assertSame(1, $insights['count']);
        self::assertSame(4.0, (float) $insights['average']);
        self::assertSame(['positive' => 1, 'negative' => 0, 'score' => 0.9], $insights['aspects']['cleanliness']);
        self::assertSame(['positive' => 0, 'negative' => 1, 'score' => -0.5], $insights['aspects']['breakfast']);
        self::assertSame(1.0, (float) $insights['aspects']['staff']['score'], 'Clamped to [-1, 1]');
        self::assertArrayNotHasKey('teleportation', $insights['aspects']);

        $listed = $this->api('GET', '/api/partner/reviews', null, 'partner')['items'][0];
        self::assertSame('mixed', $listed['analysis']['label']);
        self::assertSame(0, $this->api('GET', '/api/partner/reviews', null, 'rival')['total']);

        $page = $this->api('GET', '/api/public/properties/'.$this->em->getRepository(\App\Entity\Property::class)->findOneBy([])->getSlug(), null, null);
        self::assertSame(1, $page['reviews']['count']);
        self::assertSame('Alice T.', $page['reviews']['latest'][0]['author']);
        self::assertArrayNotHasKey('analysis', $page['reviews']['latest'][0], 'Raw analysis stays private');
    }

    public function testPartnersReplyButOnlyTheTeamModerates(): void
    {
        $booking = $this->completedStay();
        $review = $this->api('POST', '/api/bookings/'.$booking['id'].'/review', ['rating' => 2, 'comment' => 'Trop de bruit la nuit, mal dormi.']);
        self::assertSame('Merci, nous avons changé les fenêtres.', $this->api('POST', '/api/partner/reviews/'.$review['id'].'/reply', ['reply' => 'Merci, nous avons changé les fenêtres.'], 'partner')['reply']);
        $this->api('POST', '/api/partner/reviews/'.$review['id'].'/status', ['status' => 'hidden'], 'partner');
        self::assertSame(403, $this->httpStatus(), 'A hotel cannot hide a bad review');
        self::assertSame('hidden', $this->api('POST', '/api/partner/reviews/'.$review['id'].'/status', ['status' => 'hidden'], 'admin')['status']);
    }

    public function testInvoicesArePdfsOfPaidBookings(): void
    {
        $booking = $this->bookStay($this->property());
        $this->client->request('GET', '/api/bookings/'.$booking['id'].'/invoice', [], [], ['HTTP_AUTHORIZATION' => 'Bearer '.self::token('alice', ['CUSTOMER'])]);
        self::assertSame(409, $this->httpStatus(), 'Not paid yet');
        $this->paymentSucceeded($booking['id'], $booking['total']);

        $this->client->request('GET', '/api/bookings/'.$booking['id'].'/invoice', [], [], ['HTTP_AUTHORIZATION' => 'Bearer '.self::token('alice', ['CUSTOMER'])]);
        self::assertSame(200, $this->httpStatus());
        self::assertSame('application/pdf', $this->client->getResponse()->headers->get('Content-Type'));
        self::assertStringStartsWith('%PDF-', (string) $this->client->getInternalResponse()->getContent());

        $this->client->request('GET', '/api/partner/bookings/'.$booking['id'].'/invoice', [], [], ['HTTP_AUTHORIZATION' => 'Bearer '.self::token('p', ['PARTNER'], 'org-rival')]);
        self::assertSame(404, $this->httpStatus());
    }

    public function testInvoiceHtmlEscapesTravellerInput(): void
    {
        $type = $this->property();
        $booking = $this->api('POST', '/api/bookings/stays', ['roomTypeId' => $type->getId()->toRfc4122(), 'checkIn' => '2027-02-10', 'checkOut' => '2027-02-12', 'adults' => 2, 'guestName' => '<img src=http://evil.example/x>', 'guestEmail' => 'a@example.com']);
        $this->paymentSucceeded($booking['id'], $booking['total']);
        $html = static::getContainer()->get(\App\Invoice\InvoiceRenderer::class)->html($this->em->find(\App\Entity\Booking::class, $booking['id']));
        self::assertStringNotContainsString('<img', $html);
        self::assertStringContainsString('&lt;img', $html);
    }

    public function testFavourites(): void
    {
        $type = $this->property();
        $id = $type->getProperty()->getId()->toRfc4122();
        $this->api('PUT', '/api/favorites/'.$id);
        $this->api('PUT', '/api/favorites/'.$id);
        self::assertSame(204, $this->httpStatus());
        self::assertCount(1, $this->api('GET', '/api/favorites')['items']);
        self::assertCount(0, $this->api('GET', '/api/favorites', null, 'bob')['items']);
        $this->api('DELETE', '/api/favorites/'.$id);
        self::assertCount(0, $this->api('GET', '/api/favorites')['items']);
        $this->api('PUT', '/api/favorites/00000000-0000-0000-0000-000000000000');
        self::assertSame(404, $this->httpStatus());
    }

    public function testGdprExportAndErasure(): void
    {
        $booking = $this->completedStay();
        $this->api('POST', '/api/bookings/'.$booking['id'].'/review', ['rating' => 5, 'comment' => 'Séjour parfait, merci beaucoup.']);
        $upcoming = $this->bookStay($this->em->getRepository(\App\Entity\RoomType::class)->findOneBy([]), '2027-03-01', '2027-03-02');

        $export = $this->api('GET', '/api/account/export');
        self::assertCount(2, $export['bookings']);
        self::assertCount(1, $export['reviews']);

        $refused = $this->api('DELETE', '/api/account');
        self::assertSame(409, $this->httpStatus(), 'Upcoming booking first');
        self::assertSame([$upcoming['reference']], $refused['errors']['bookings']);

        $this->api('POST', '/api/bookings/'.$upcoming['id'].'/cancel');
        self::assertSame(['anonymizedBookings' => 2], $this->api('DELETE', '/api/account'));
        $after = $this->api('GET', '/api/bookings/'.$booking['id']);
        self::assertSame('Voyageur anonymisé', $after['guest']['name']);
        self::assertStringEndsWith('@invalid.example', $after['guest']['email']);
        self::assertSame($booking['total'], $after['total'], 'Amounts are kept for accounting');
        $page = $this->api('GET', '/api/public/properties/'.$this->em->getRepository(\App\Entity\Property::class)->findOneBy([])->getSlug(), null, null);
        self::assertSame('Voyageur', $page['reviews']['latest'][0]['author']);
    }
}
