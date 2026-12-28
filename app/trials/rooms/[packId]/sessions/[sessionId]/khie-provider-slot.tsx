'use client';
import dynamic from 'next/dynamic';
const Provider=dynamic(()=>import('./khie-provider').then(module=>module.KhieTemporaryWalletProvider),{ssr:false,loading:()=> <p>Starting temporary wallet…</p>});
export function KhieTemporaryWalletProviderSlot(props:{packId:string;sessionId:string;resourceId:string;showRelay?:boolean;durableApprovals?:boolean;receiptOnly?:boolean}){return <Provider {...props}/>}
