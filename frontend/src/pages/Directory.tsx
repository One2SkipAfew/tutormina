import { useState, useEffect, useMemo } from 'react';
import { Search, SlidersHorizontal, Sparkles, Check, X } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import type { Profile, ProviderDetails } from '../types/lms';
import ProviderTile from '../components/directory/ProviderTile';
import BookingCalendarModal from '../components/directory/BookingCalendarModal';
import { useAuth } from '../contexts/AuthContext';

interface DirectoryProfile extends Profile {
  provider_details: ProviderDetails;
}

type RateFilter = 'any' | 'under350' | '350to650' | 'over650';
type SortOption = 'recommended' | 'rate_asc' | 'rate_desc' | 'rating_desc';

export default function Directory() {
  const { session } = useAuth();
  const [providers, setProviders] = useState<DirectoryProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterRole, setFilterRole] = useState<'all' | 'tutor' | 'coach'>(() => {
    const params = new URLSearchParams(window.location.search);
    const type = params.get('type');
    return type === 'tutor' || type === 'coach' ? type : 'all';
  });
  const [selectedSpecialties, setSelectedSpecialties] = useState<string[]>([]);
  const [specialtySearch, setSpecialtySearch] = useState('');
  const [filterVirtual, setFilterVirtual] = useState(false);
  const [filterInPerson, setFilterInPerson] = useState(false);
  const [rateFilter, setRateFilter] = useState<RateFilter>('any');
  const [sortBy, setSortBy] = useState<SortOption>('recommended');
  const [selectedProvider, setSelectedProvider] = useState<DirectoryProfile | null>(null);
  const [bookingType, setBookingType] = useState<'session' | 'intro_call'>('session');
  const [showAuthPrompt, setShowAuthPrompt] = useState(false);

  useEffect(() => {
    async function fetchProviders() {
      setLoading(true);
      const { data } = await supabase
        .from('profiles')
        .select(`
          *,
          provider_details (*)
        `)
        .in('role', ['tutor', 'coach'])
        .eq('status', 'approved');

      if (data) {
        const validProviders = (data as unknown as DirectoryProfile[]).filter((p) => p.provider_details);
        setProviders(validProviders);
      }
      setLoading(false);
    }

    fetchProviders();
  }, []);

  const allSpecialties = useMemo(
    () => Array.from(new Set(providers.flatMap((p) => p.provider_details.specialties ?? []))).sort(),
    [providers]
  );

  const virtualCount = useMemo(
    () => providers.filter((p) => p.provider_details.offers_virtual).length,
    [providers]
  );
  const inPersonCount = useMemo(
    () => providers.filter((p) => p.provider_details.offers_in_person).length,
    [providers]
  );

  const filteredProviders = useMemo(() => {
    const query = specialtySearch.trim().toLowerCase();

    const list = providers.filter((p) => {
      if (filterRole !== 'all' && p.role !== filterRole) return false;

      if (filterVirtual && !filterInPerson && !p.provider_details.offers_virtual) return false;
      if (filterInPerson && !filterVirtual && !p.provider_details.offers_in_person) return false;
      if (filterVirtual && filterInPerson && !p.provider_details.offers_virtual && !p.provider_details.offers_in_person) {
        return false;
      }

      const providerSpecialties = p.provider_details.specialties ?? [];
      if (selectedSpecialties.length > 0) {
        if (!selectedSpecialties.some((s) => providerSpecialties.includes(s))) return false;
      }

      if (query) {
        const fullName = `${p.first_name} ${p.last_name}`.toLowerCase();
        const bio = (p.provider_details.bio || '').toLowerCase();
        const quals = (p.provider_details.qualifications || '').toLowerCase();
        const matchesSpec = providerSpecialties.some((s) => s.toLowerCase().includes(query));
        if (!fullName.includes(query) && !bio.includes(query) && !quals.includes(query) && !matchesSpec) {
          return false;
        }
      }

      if (rateFilter !== 'any') {
        const rate = p.provider_details.rate_amount;
        if (rate == null) return false;
        if (rateFilter === 'under350' && rate >= 350) return false;
        if (rateFilter === '350to650' && (rate < 350 || rate > 650)) return false;
        if (rateFilter === 'over650' && rate <= 650) return false;
      }

      return true;
    });

    const sorted = [...list];
    if (sortBy === 'rate_asc') {
      sorted.sort((a, b) => (a.provider_details.rate_amount ?? 999999) - (b.provider_details.rate_amount ?? 999999));
    } else if (sortBy === 'rate_desc') {
      sorted.sort((a, b) => (b.provider_details.rate_amount ?? 0) - (a.provider_details.rate_amount ?? 0));
    } else if (sortBy === 'rating_desc') {
      sorted.sort((a, b) => (b.provider_details.rating ?? 0) - (a.provider_details.rating ?? 0));
    }
    return sorted;
  }, [providers, filterRole, filterVirtual, filterInPerson, selectedSpecialties, specialtySearch, rateFilter, sortBy]);

  const toggleSpecialty = (spec: string) => {
    setSelectedSpecialties((prev) => (prev.includes(spec) ? prev.filter((s) => s !== spec) : [...prev, spec]));
  };

  const resetFilters = () => {
    setFilterRole('all');
    setSelectedSpecialties([]);
    setSpecialtySearch('');
    setFilterVirtual(false);
    setFilterInPerson(false);
    setRateFilter('any');
    setSortBy('recommended');
  };

  const handleBookClick = (provider: DirectoryProfile, type: 'session' | 'intro_call' = 'session') => {
    if (!session) {
      setShowAuthPrompt(true);
    } else {
      setBookingType(type);
      setSelectedProvider(provider);
    }
  };

  return (
    <div style={{ background: '#FAF8F3', minHeight: 'calc(100vh - 64px)', padding: '2.25rem 0 4rem' }}>
      <div className="container">
        {/* Top Header Bar: Left Title & Subtitle, Right Search + Segmented Role Toggle */}
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '1.25rem',
            paddingBottom: '1.75rem',
            marginBottom: '1.75rem',
            borderBottom: '1px solid #D5D2C8',
          }}
        >
          <div>
            <h1
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: '2.1rem',
                fontWeight: 700,
                color: '#151E17',
                margin: '0 0 0.35rem 0',
                letterSpacing: '-0.02em',
              }}
            >
              Find Your Expert
            </h1>
            <p style={{ fontSize: '0.96rem', color: '#454E46', margin: 0 }}>
              Browse vetted tutors for the Student Zone and certified coaches for 1-on-1 Client sessions.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
            {/* Search Input */}
            <div style={{ position: 'relative', minWidth: '270px', flex: '1 1 270px' }}>
              <Search
                size={15}
                style={{
                  position: 'absolute',
                  left: '0.9rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: '#717971',
                  pointerEvents: 'none',
                }}
              />
              <input
                type="text"
                value={specialtySearch}
                onChange={(e) => setSpecialtySearch(e.target.value)}
                placeholder="Search by subject, coach, or specialty..."
                style={{
                  width: '100%',
                  padding: '0.6rem 2rem 0.6rem 2.35rem',
                  borderRadius: '999px',
                  border: '1px solid #D5D2C8',
                  background: '#F4F1EA',
                  color: '#151E17',
                  fontSize: '0.86rem',
                  outline: 'none',
                }}
              />
              {specialtySearch && (
                <button
                  type="button"
                  onClick={() => setSpecialtySearch('')}
                  aria-label="Clear search"
                  style={{
                    position: 'absolute',
                    right: '0.7rem',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    border: 'none',
                    background: 'none',
                    color: '#717971',
                    cursor: 'pointer',
                    display: 'inline-flex',
                  }}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {/* Segmented Pill Toggle */}
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                background: '#FFFFFF',
                border: '1px solid #D5D2C8',
                borderRadius: '999px',
                padding: '0.22rem',
                gap: '0.15rem',
              }}
            >
              {(
                [
                  { id: 'all', label: `All (${providers.length})` },
                  { id: 'tutor', label: 'Tutors' },
                  { id: 'coach', label: 'Coaches' },
                ] as const
              ).map((tab) => {
                const active = filterRole === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterRole(tab.id)}
                    style={{
                      padding: '0.42rem 0.95rem',
                      borderRadius: '999px',
                      border: 'none',
                      background: active ? '#265336' : 'transparent',
                      color: active ? '#FFFFFF' : '#454E46',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 2-Column Body: Filter Sidebar + Expert Grid */}
        <div className="directory-layout">
          {/* Left Filter Sidebar */}
          <aside className="directory-sidebar">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingBottom: '0.9rem',
                marginBottom: '1rem',
                borderBottom: '1px solid #D5D2C8',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700, fontSize: '0.94rem', color: '#151E17' }}>
                <SlidersHorizontal size={15} color="#265336" />
                <span>Filter Experts</span>
              </div>
              <button
                type="button"
                onClick={resetFilters}
                style={{
                  border: 'none',
                  background: 'none',
                  color: '#265336',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  padding: 0,
                }}
              >
                Reset
              </button>
            </div>

            {/* Session Format */}
            <div style={{ marginBottom: '1.25rem', paddingBottom: '1.1rem', borderBottom: '1px solid #EDE9DF' }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#151E17', marginBottom: '0.7rem' }}>
                Session Format
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                {[
                  { label: 'Virtual (Online)', count: virtualCount, checked: filterVirtual, toggle: () => setFilterVirtual((v) => !v) },
                  { label: 'In-Person', count: inPersonCount, checked: filterInPerson, toggle: () => setFilterInPerson((v) => !v) },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={opt.toggle}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      background: 'none',
                      border: 'none',
                      padding: '0.15rem 0',
                      cursor: 'pointer',
                      textAlign: 'left',
                      width: '100%',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.55rem', fontSize: '0.84rem', color: '#151E17' }}>
                      <span
                        style={{
                          width: '17px',
                          height: '17px',
                          borderRadius: '50%',
                          background: opt.checked ? '#265336' : '#FFFFFF',
                          border: opt.checked ? '1.5px solid #265336' : '1.5px solid #D5D2C8',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: '#FFFFFF',
                          flexShrink: 0,
                        }}
                      >
                        {opt.checked && <Check size={11} strokeWidth={3} />}
                      </span>
                      {opt.label}
                    </span>
                    <span style={{ fontSize: '0.76rem', color: '#717971', fontFamily: 'var(--font-mono)' }}>{opt.count}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Specialties */}
            {allSpecialties.length > 0 && (
              <div style={{ marginBottom: '1.25rem', paddingBottom: '1.1rem', borderBottom: '1px solid #EDE9DF' }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#151E17', marginBottom: '0.7rem' }}>
                  Specialties
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                  {allSpecialties.map((spec) => {
                    const active = selectedSpecialties.includes(spec);
                    const displaySpec = spec.length > 22 ? spec.substring(0, 19) + '…' : spec;
                    return (
                      <button
                        key={spec}
                        type="button"
                        onClick={() => toggleSpecialty(spec)}
                        style={{
                          fontSize: '0.76rem',
                          padding: '0.32rem 0.72rem',
                          borderRadius: '999px',
                          border: active ? '1px solid #265336' : '1px solid #D5D2C8',
                          background: active ? '#265336' : '#FFFFFF',
                          color: active ? '#FFFFFF' : '#454E46',
                          fontWeight: 500,
                          cursor: 'pointer',
                          transition: 'all 0.15s',
                        }}
                      >
                        {displaySpec}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Hourly Rate */}
            <div style={{ marginBottom: '1.25rem' }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#151E17', marginBottom: '0.7rem' }}>
                Hourly Rate
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {(
                  [
                    { id: 'any', label: 'Any rate' },
                    { id: 'under350', label: 'Under R350/hr' },
                    { id: '350to650', label: 'R350 – R650/hr' },
                    { id: 'over650', label: 'Over R650/hr' },
                  ] as const
                ).map((opt) => {
                  const active = rateFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setRateFilter(opt.id)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.55rem',
                        background: 'none',
                        border: 'none',
                        padding: '0.15rem 0',
                        cursor: 'pointer',
                        fontSize: '0.84rem',
                        color: active ? '#151E17' : '#454E46',
                        fontWeight: active ? 600 : 400,
                      }}
                    >
                      <span
                        style={{
                          width: '16px',
                          height: '16px',
                          borderRadius: '50%',
                          border: active ? '5px solid #265336' : '1.5px solid #D5D2C8',
                          background: '#FFFFFF',
                          flexShrink: 0,
                        }}
                      />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Recommendation Callout */}
            <div
              style={{
                background: '#E2EFE6',
                borderRadius: '10px',
                padding: '1rem',
                color: '#143520',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.45rem', fontWeight: 700, fontSize: '0.86rem', marginBottom: '0.35rem' }}>
                <Sparkles size={15} color="#265336" style={{ flexShrink: 0, marginTop: '2px' }} />
                <span>Need a recommendation?</span>
              </div>
              <p style={{ fontSize: '0.78rem', lineHeight: 1.5, margin: '0 0 0.6rem 0', color: '#1F3F28' }}>
                Chommie can match you with the right tutor or coach based on your syllabus.
              </p>
              <a
                href={session ? '/dashboard/ai-insights' : '/register'}
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  color: '#265336',
                  textDecoration: 'none',
                }}
              >
                Ask Chommie →
              </a>
            </div>
          </aside>

          {/* Right Main Content Area */}
          <div style={{ minWidth: 0 }}>
            {/* Results Count + Sort Bar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '0.75rem',
                marginBottom: '1.15rem',
              }}
            >
              <div style={{ fontSize: '0.88rem', color: '#454E46' }}>
                Showing <strong style={{ color: '#151E17' }}>{filteredProviders.length} {filteredProviders.length === 1 ? 'expert' : 'experts'}</strong> available
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <label htmlFor="directory-sort" style={{ fontSize: '0.82rem', color: '#717971' }}>
                  Sort by
                </label>
                <select
                  id="directory-sort"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  style={{
                    padding: '0.42rem 0.85rem',
                    borderRadius: '999px',
                    border: '1px solid #D5D2C8',
                    background: '#FFFFFF',
                    color: '#151E17',
                    fontSize: '0.82rem',
                    fontWeight: 500,
                    cursor: 'pointer',
                  }}
                >
                  <option value="recommended">Recommended</option>
                  <option value="rate_asc">Rate: Low to High</option>
                  <option value="rate_desc">Rate: High to Low</option>
                  <option value="rating_desc">Highest Rated</option>
                </select>
              </div>
            </div>

            {loading ? (
              <div
                style={{
                  textAlign: 'center',
                  padding: '3rem',
                  color: '#454E46',
                  background: '#FFFFFF',
                  border: '1px solid #D5D2C8',
                  borderRadius: '12px',
                }}
              >
                Loading experts...
              </div>
            ) : filteredProviders.length === 0 ? (
              <div
                style={{
                  textAlign: 'center',
                  padding: '3rem',
                  color: '#454E46',
                  background: '#FFFFFF',
                  border: '1px solid #D5D2C8',
                  borderRadius: '12px',
                }}
              >
                <p style={{ margin: '0 0 1rem 0', fontWeight: 600, color: '#151E17' }}>No experts found matching your filters.</p>
                <button type="button" onClick={resetFilters} className="btn btn-outline" style={{ fontSize: '0.84rem' }}>
                  Reset Filters
                </button>
              </div>
            ) : (
              <div className="directory-cards-grid">
                {filteredProviders.map((provider) => (
                  <ProviderTile
                    key={provider.id}
                    profile={provider}
                    details={provider.provider_details}
                    onBook={() => handleBookClick(provider, 'session')}
                    onBookIntro={() => handleBookClick(provider, 'intro_call')}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Booking Modal */}
        {selectedProvider && (
          <BookingCalendarModal
            provider={selectedProvider}
            bookingType={bookingType}
            onClose={() => setSelectedProvider(null)}
          />
        )}

        {/* Auth Prompt Modal */}
        {showAuthPrompt && (
          <div
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              background: 'rgba(21, 30, 23, 0.5)',
              zIndex: 1000,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '1rem',
            }}
          >
            <div
              className="animate-slide-up"
              style={{
                background: '#FFFFFF',
                border: '1px solid #D5D2C8',
                borderRadius: '14px',
                padding: '2rem',
                width: '100%',
                maxWidth: '400px',
                textAlign: 'center',
              }}
            >
              <h3 style={{ fontFamily: 'var(--font-display)', fontSize: '1.25rem', marginBottom: '0.75rem', color: '#151E17' }}>
                Authentication Required
              </h3>
              <p style={{ color: '#454E46', marginBottom: '1.75rem', fontSize: '0.92rem' }}>
                Please log in or register an account to book a session with our experts.
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => (window.location.href = `/login?redirect=${encodeURIComponent(window.location.pathname)}`)}
                >
                  Log In
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => (window.location.href = `/register?redirect=${encodeURIComponent(window.location.pathname)}`)}
                >
                  Register
                </button>
                <button
                  type="button"
                  style={{ background: 'none', border: 'none', color: '#717971', marginTop: '0.25rem', cursor: 'pointer', fontSize: '0.86rem' }}
                  onClick={() => setShowAuthPrompt(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
