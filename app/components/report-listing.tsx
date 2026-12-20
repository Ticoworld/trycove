import Link from 'next/link';
import {authenticatedUser} from '../../lib/authorization';
import {ActionForm} from '../account/action-form';
import {PendingButton} from '../organizer/trial-packs/pending-button';
import {reportListing} from './listing-report-actions';
import {WorkspaceDialog} from '../workspace-dialog';

export async function ReportListing({projectId, trialId}: {projectId: string; trialId?: string}) {
  const user = await authenticatedUser();
  const label = trialId ? 'Flag this trial' : 'Flag this listing';
  return <WorkspaceDialog label={label} look="quiet">
    {user?<ActionForm className="stack" action={reportListing.bind(null,projectId,trialId)}>
      <label>Reason <select name="reason" required>
        <option value="spam">Spam</option><option value="impersonation">Impersonation</option>
        <option value="unsafe-link">Unsafe link</option><option value="other">Other</option>
      </select></label>
      <label>Details (optional) <textarea name="detail" maxLength={1000}/></label>
      <PendingButton label="Send report" pendingLabel="Sending…"/>
    </ActionForm>:<p><Link href="/account">Sign in</Link> to report this {trialId?'trial':'listing'}.</p>}
  </WorkspaceDialog>;
}
