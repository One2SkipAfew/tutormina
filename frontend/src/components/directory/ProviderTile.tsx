import { ArrowRight, GraduationCap, Award, Star } from 'lucide-react';
import { formatRate } from '../../types/lms';
import type { Profile, ProviderDetails } from '../../types/lms';
import SocialLinks from '../social/SocialLinks';

interface ProviderTileProps {
  profile: Profile;
  details: ProviderDetails;
  onBook: () => void;
  onBookIntro?: () => void;
}

export default function ProviderTile({ profile, details, onBook, onBookIntro }: ProviderTileProps) {
  const isCoach = profile.role === 'coach';
  const fullName = `${profile.first_name} ${profile.last_name}`;

  const rating = details.rating || 5.0;
  const experience = details.years_of_experience;
  const specialties = details.specialties || [];

  const formatLabels: string[] = [];
  if (details.offers_virtual) formatLabels.push('Virtual');
  if (details.offers_in_person) formatLabels.push('In-Person');
  const formatText =
    formatLabels.length === 2
      ? 'Virtual · In-Person'
      : formatLabels.length === 1
        ? `${formatLabels[0]} Only`
        : 'Flexible Format';

  const topAccent = isCoach ? '#E75526' : '#3E6B4C';
  const rolePillBg = isCoach ? '#FFEDE6' : '#E2EFE6';
  const rolePillColor = isCoach ? '#6B1A00' : '#143520';
  const rolePillLabel = isCoach ? 'Coach · Registers Clients' : 'Tutor · Student Zone';
  const ctaBg = isCoach ? '#C03B0E' : '#265336';
  const ctaHoverBg = isCoach ? '#E75526' : '#1F3F28';
  const ctaLabel = isCoach ? 'Book as Client' : 'Book as Student';

  const rateFormatted =
    details.rate_visible && details.rate_amount != null
      ? formatRate(details.rate_amount, details.rate_currency)
      : null;

  return (
    <div
      style={{
        background: '#FFFFFF',
        borderRadius: '12px',
        padding: '1.35rem 1.4rem',
        border: '1px solid #D5D2C8',
        borderTop: `4px solid ${topAccent}`,
        boxShadow: '0 1px 3px rgba(21, 30, 23, 0.04)',
        display: 'flex',
        flexDirection: 'column',
        textAlign: 'left',
        height: '100%',
        transition: 'box-shadow 0.2s ease, transform 0.2s ease',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.boxShadow = '0 8px 24px rgba(21, 30, 23, 0.08)';
        e.currentTarget.style.transform = 'translateY(-1px)';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.boxShadow = '0 1px 3px rgba(21, 30, 23, 0.04)';
        e.currentTarget.style.transform = 'translateY(0)';
      }}
    >
      {/* Top Row: Avatar + Name + Role Pill + Rating */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '0.9rem' }}>
        <a
          href={`/directory/${profile.id}`}
          style={{
            width: '56px',
            height: '56px',
            borderRadius: '50%',
            background: '#F4F1EA',
            backgroundImage: details.avatar_url ? `url(${details.avatar_url})` : 'none',
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '1.1rem',
            fontWeight: 700,
            color: '#265336',
            border: '2px solid #D5D2C8',
            flexShrink: 0,
            textDecoration: 'none',
          }}
        >
          {!details.avatar_url && (`${profile.first_name?.[0] ?? ''}${profile.last_name?.[0] ?? ''}`.toUpperCase() || '?')}
        </a>

        <div style={{ minWidth: 0, flex: 1 }}>
          <a
            href={`/directory/${profile.id}`}
            style={{
              display: 'inline-block',
              fontFamily: 'var(--font-display)',
              fontSize: '1.08rem',
              fontWeight: 700,
              color: '#151E17',
              textDecoration: 'none',
              marginBottom: '0.3rem',
              lineHeight: 1.25,
            }}
          >
            {fullName}
          </a>

          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                padding: '0.2rem 0.6rem',
                borderRadius: '999px',
                background: rolePillBg,
                color: rolePillColor,
                fontSize: '0.72rem',
                fontWeight: 600,
                lineHeight: 1.2,
              }}
            >
              {rolePillLabel}
            </span>

            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.22rem',
                fontSize: '0.76rem',
                color: '#454E46',
                fontWeight: 500,
              }}
            >
              <Star size={12} fill="#E75526" color="#E75526" />
              <span style={{ fontWeight: 600, color: '#151E17' }}>{rating.toFixed(1)}</span>
              {experience != null && (
                <>
                  <span style={{ color: '#717971' }}>·</span>
                  <span>{experience} yrs exp</span>
                </>
              )}
            </span>
          </div>
        </div>
      </div>

      {/* Bio */}
      {details.bio && (
        <p
          style={{
            margin: '0 0 0.85rem 0',
            fontSize: '0.86rem',
            color: '#454E46',
            lineHeight: 1.55,
          }}
        >
          {details.bio.length > 135 ? `${details.bio.slice(0, 135)}…` : details.bio}
        </p>
      )}

      {/* Specialties + Qualifications Pills */}
      {(specialties.length > 0 || details.qualifications) && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '0.4rem',
            marginBottom: '1rem',
          }}
        >
          {specialties.slice(0, 3).map((spec) => {
            const displaySpec = spec.length > 24 ? spec.substring(0, 21) + '…' : spec;
            return (
              <span
                key={spec}
                style={{
                  fontSize: '0.74rem',
                  padding: '0.26rem 0.65rem',
                  borderRadius: '999px',
                  background: '#F4F1EA',
                  color: '#151E17',
                  fontWeight: 500,
                }}
              >
                {displaySpec}
              </span>
            );
          })}
          {details.qualifications && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
                fontSize: '0.74rem',
                padding: '0.26rem 0.65rem',
                borderRadius: '999px',
                background: '#F4F1EA',
                color: '#151E17',
                fontWeight: 600,
              }}
            >
              {isCoach ? (
                <Award size={12} color="#C03B0E" />
              ) : (
                <GraduationCap size={12} color="#265336" />
              )}
              {details.qualifications.length > 26
                ? `${details.qualifications.slice(0, 23)}…`
                : details.qualifications}
            </span>
          )}
          {specialties.length > 3 && (
            <span
              style={{
                fontSize: '0.72rem',
                padding: '0.26rem 0.55rem',
                borderRadius: '999px',
                background: '#FAF8F3',
                color: '#717971',
                border: '1px solid #D5D2C8',
              }}
            >
              +{specialties.length - 3}
            </span>
          )}
        </div>
      )}

      {/* Optional Social Links */}
      <SocialLinks details={details} ownerName={fullName} style={{ marginBottom: '0.75rem', justifyContent: 'flex-start' }} />

      {/* Footer Divider & Rate + CTA */}
      <div
        style={{
          marginTop: 'auto',
          paddingTop: '0.95rem',
          borderTop: '1px solid #D5D2C8',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
          flexWrap: 'wrap',
        }}
      >
        <div>
          {rateFormatted ? (
            <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.08rem', fontWeight: 700, color: '#151E17', lineHeight: 1.2 }}>
              {rateFormatted.replace('/hr', '')}
              <span style={{ fontSize: '0.78rem', fontWeight: 500, color: '#717971' }}>/hr</span>
            </div>
          ) : (
            <div style={{ fontSize: '0.86rem', fontWeight: 600, color: '#151E17' }}>Contact for rate</div>
          )}
          <div style={{ fontSize: '0.74rem', color: '#717971', marginTop: '0.15rem' }}>{formatText}</div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
          {onBookIntro && (
            <button
              type="button"
              onClick={onBookIntro}
              title="Book a short introductory call"
              style={{
                padding: '0.5rem 0.8rem',
                borderRadius: '999px',
                border: '1px solid #D5D2C8',
                background: '#FFFFFF',
                color: '#454E46',
                fontSize: '0.78rem',
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'border-color 0.15s, color 0.15s',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = '#265336';
                e.currentTarget.style.color = '#265336';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = '#D5D2C8';
                e.currentTarget.style.color = '#454E46';
              }}
            >
              Intro Call
            </button>
          )}
          <button
            type="button"
            onClick={onBook}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              padding: '0.55rem 1.1rem',
              borderRadius: '999px',
              border: 'none',
              background: ctaBg,
              color: '#FFFFFF',
              fontSize: '0.84rem',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'background-color 0.15s',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = ctaHoverBg;
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = ctaBg;
            }}
          >
            {ctaLabel}
            <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
