'use client';

import {useTransition} from 'react';
import {useRouter} from 'next/navigation';

export function PudgeRefresh() {
  const router=useRouter();
  const [refreshing,startTransition]=useTransition();
  return <button type="button" disabled={refreshing} onClick={()=>startTransition(()=>router.refresh())}>
    {refreshing?'Checking payout…':'Check payout status'}
  </button>;
}
