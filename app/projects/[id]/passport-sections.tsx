import Link from 'next/link';

export const passportSections = ['overview', 'connections', 'trials', 'evidence'] as const;
export type PassportSection = typeof passportSections[number];

export function passportSectionHref(id: string, district: string | undefined, section: PassportSection) {
  const params = new URLSearchParams();
  if (district) params.set('region', district);
  if (section !== 'overview') params.set('view', section);
  const query = params.toString();
  return `/projects/${encodeURIComponent(id)}${query ? `?${query}` : ''}`;
}

export function PassportSections({id, district, view}: {
  id: string;
  district?: string;
  view: PassportSection;
}) {
  return <nav className="passport-tabs" aria-label="Passport sections">
    {passportSections.map(section => <Link
      key={section}
      aria-current={view === section ? 'page' : undefined}
      href={passportSectionHref(id, district, section)}
    >{section[0].toUpperCase() + section.slice(1)}</Link>)}
  </nav>;
}
