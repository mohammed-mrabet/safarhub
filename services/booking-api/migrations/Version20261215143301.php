<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Auto-generated Migration: Please modify to your needs!
 */
final class Version20261215143301 extends AbstractMigration
{
    public function getDescription(): string
    {
        return '';
    }

    public function up(Schema $schema): void
    {
        // this up() migration is auto-generated, please modify it to your needs
        $this->addSql('CREATE TABLE favorite (id UUID NOT NULL, customer_id VARCHAR(64) NOT NULL, created_at TIMESTAMP(0) WITHOUT TIME ZONE NOT NULL, property_id UUID NOT NULL, PRIMARY KEY (id))');
        $this->addSql('CREATE UNIQUE INDEX uniq_favorite ON favorite (customer_id, property_id)');
        $this->addSql('CREATE INDEX IDX_68C58ED9549213EC ON favorite (property_id)');
        $this->addSql('CREATE TABLE promo_code (id UUID NOT NULL, redemptions INT NOT NULL, active BOOLEAN NOT NULL, code VARCHAR(32) NOT NULL, org_id VARCHAR(64) DEFAULT NULL, percent_off SMALLINT NOT NULL, valid_from DATE NOT NULL, valid_until DATE NOT NULL, max_redemptions INT NOT NULL, min_nights SMALLINT NOT NULL, PRIMARY KEY (id))');
        $this->addSql('CREATE UNIQUE INDEX uniq_promo_code ON promo_code (code)');
        $this->addSql('CREATE TABLE promo_redemption (id UUID NOT NULL, customer_id VARCHAR(64) NOT NULL, created_at TIMESTAMP(0) WITHOUT TIME ZONE NOT NULL, promo_code_id UUID NOT NULL, booking_id UUID NOT NULL, PRIMARY KEY (id))');
        $this->addSql('CREATE UNIQUE INDEX UNIQ_70FA94403301C60 ON promo_redemption (booking_id)');
        $this->addSql('CREATE UNIQUE INDEX uniq_promo_customer ON promo_redemption (promo_code_id, customer_id)');
        $this->addSql('CREATE INDEX IDX_70FA94402FAE4625 ON promo_redemption (promo_code_id)');
        $this->addSql('CREATE TABLE review (id UUID NOT NULL, status VARCHAR(10) NOT NULL, partner_reply VARCHAR(1000) DEFAULT NULL, replied_at TIMESTAMP(0) WITHOUT TIME ZONE DEFAULT NULL, analysis JSON DEFAULT NULL, analyzed_at TIMESTAMP(0) WITHOUT TIME ZONE DEFAULT NULL, org_id VARCHAR(64) NOT NULL, author_name VARCHAR(60) NOT NULL, rating SMALLINT NOT NULL, comment VARCHAR(2000) NOT NULL, locale VARCHAR(2) NOT NULL, created_at TIMESTAMP(0) WITHOUT TIME ZONE NOT NULL, booking_id UUID NOT NULL, property_id UUID DEFAULT NULL, excursion_id UUID DEFAULT NULL, PRIMARY KEY (id))');
        $this->addSql('CREATE UNIQUE INDEX UNIQ_794381C63301C60 ON review (booking_id)');
        $this->addSql('CREATE INDEX idx_review_property ON review (property_id, status, created_at)');
        $this->addSql('CREATE INDEX idx_review_org ON review (org_id, created_at)');
        $this->addSql('CREATE INDEX IDX_794381C6549213EC ON review (property_id)');
        $this->addSql('CREATE INDEX IDX_794381C64AB4296F ON review (excursion_id)');
        $this->addSql('ALTER TABLE favorite ADD CONSTRAINT FK_68C58ED9549213EC FOREIGN KEY (property_id) REFERENCES property (id) ON DELETE CASCADE NOT DEFERRABLE');
        $this->addSql('ALTER TABLE promo_redemption ADD CONSTRAINT FK_70FA94402FAE4625 FOREIGN KEY (promo_code_id) REFERENCES promo_code (id) ON DELETE CASCADE NOT DEFERRABLE');
        $this->addSql('ALTER TABLE promo_redemption ADD CONSTRAINT FK_70FA94403301C60 FOREIGN KEY (booking_id) REFERENCES booking (id) ON DELETE CASCADE NOT DEFERRABLE');
        $this->addSql('ALTER TABLE review ADD CONSTRAINT FK_794381C63301C60 FOREIGN KEY (booking_id) REFERENCES booking (id) NOT DEFERRABLE');
        $this->addSql('ALTER TABLE review ADD CONSTRAINT FK_794381C6549213EC FOREIGN KEY (property_id) REFERENCES property (id)');
        $this->addSql('ALTER TABLE review ADD CONSTRAINT FK_794381C64AB4296F FOREIGN KEY (excursion_id) REFERENCES excursion (id)');
        $this->addSql('ALTER TABLE booking ADD promo_code VARCHAR(32) DEFAULT NULL');
        $this->addSql('ALTER TABLE booking ADD discount INT DEFAULT 0 NOT NULL');
        $this->addSql('ALTER TABLE booking ADD anonymized_at TIMESTAMP(0) WITHOUT TIME ZONE DEFAULT NULL');
    }

    public function down(Schema $schema): void
    {
        // this down() migration is auto-generated, please modify it to your needs
        $this->addSql('ALTER TABLE favorite DROP CONSTRAINT FK_68C58ED9549213EC');
        $this->addSql('ALTER TABLE promo_redemption DROP CONSTRAINT FK_70FA94402FAE4625');
        $this->addSql('ALTER TABLE promo_redemption DROP CONSTRAINT FK_70FA94403301C60');
        $this->addSql('ALTER TABLE review DROP CONSTRAINT FK_794381C63301C60');
        $this->addSql('ALTER TABLE review DROP CONSTRAINT FK_794381C6549213EC');
        $this->addSql('ALTER TABLE review DROP CONSTRAINT FK_794381C64AB4296F');
        $this->addSql('DROP TABLE favorite');
        $this->addSql('DROP TABLE promo_code');
        $this->addSql('DROP TABLE promo_redemption');
        $this->addSql('DROP TABLE review');
        $this->addSql('ALTER TABLE booking DROP promo_code');
        $this->addSql('ALTER TABLE booking DROP discount');
        $this->addSql('ALTER TABLE booking DROP anonymized_at');
    }
}
