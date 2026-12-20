import type {ReactNode} from 'react';
import {TrialMark} from '../trials/trial-visual';
import type {RelationshipProfile} from './relationship-profiles';
import styles from './tie.module.css';

function Float({profile}: {profile: RelationshipProfile}) {
  return <div className={styles.end}>
    <TrialMark className={`connection-mark ${styles.float}`} name={profile.name} logo={profile.logo ?? undefined}/>
    <strong>{profile.name}</strong>
  </div>;
}

/**
 * Two floats with a line slung between them, and the reason they might belong together resting in the dip.
 * Dashed means it is only an idea. Solid means a trial record exists, whatever its result.
 */
export function RelationshipVisual({consumer, provider, tested = false, children}: {
  consumer: RelationshipProfile; provider?: RelationshipProfile; tested?: boolean; children?: ReactNode;
}) {
  return <div className={styles.tie}>
    <div className={`relationship ${styles.ends}`} role="group" aria-label={provider
      ? `${consumer.name} and ${provider.name}: ${tested ? 'trial record available' : 'proposed connection'}`
      : `${consumer.name}: provider not yet identified`}>
      <Float profile={consumer}/>
      <svg className={styles.rope} viewBox="0 0 100 60" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 4C22 62 78 62 100 4" fill="none" stroke={tested ? '#ff6b2c' : '#fff'} strokeWidth={tested ? 3 : 2} strokeDasharray={tested ? undefined : '2 9'} strokeLinecap="round" vectorEffect="non-scaling-stroke"/>
      </svg>
      {provider ? <Float profile={provider}/> : <div className={styles.end}>
        <span className={`connection-mark ${styles.open}`}><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="30.5" fill="none" stroke="#fff" strokeWidth="1.6" strokeDasharray="2 6" strokeLinecap="round"/></svg></span>
        <strong>Open to a match</strong>
      </div>}
    </div>
    {children && <div className={styles.words}>{children}</div>}
  </div>;
}
