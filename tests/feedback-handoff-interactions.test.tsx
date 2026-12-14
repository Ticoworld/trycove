// @vitest-environment jsdom
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach, expect, it, vi} from 'vitest';
import {FeedbackHandoff} from '../app/trials/rooms/[packId]/sessions/[sessionId]/feedback-handoff';
import {publishFeedbackReport,revokeFeedbackReport} from '../app/trials/rooms/[packId]/sessions/[sessionId]/handoff-actions';
vi.mock('../app/trials/rooms/[packId]/sessions/[sessionId]/handoff-actions',()=>({publishFeedbackReport:vi.fn(),revokeFeedbackReport:vi.fn()}));
afterEach(()=>vi.clearAllMocks());
it('previews exactly the chosen notes, publishes to the product workspace and permits immediate revocation',async()=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
 vi.mocked(publishFeedbackReport).mockResolvedValue({ok:true,id:'report-id',url:'/share/token',exportUrl:'/export'});
 vi.mocked(revokeFeedbackReport).mockResolvedValue({ok:true});
 const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
 act(()=>root.render(<FeedbackHandoff productName="Fixture" packId="room" sessionId="session" items={[{taskId:'one',title:'First',outcome:'completed',note:'Share this'},{taskId:'two',title:'Second',outcome:'failed',note:'Keep private'}]} request="Question" requestKind="builder-declared" startedAt="2026-01-01T00:00:00Z" completedAt="2026-01-01T00:05:00Z" environment="Fixture" versionLimitations="Test version" prerequisites={[]} existingReports={[]}/>));
 const checkbox=container.querySelector<HTMLInputElement>('input[type=checkbox]')!;act(()=>checkbox.click());
 const click=async(text:string)=>act(async()=>{Array.from(container.querySelectorAll('button')).find(b=>b.textContent?.includes(text))!.click();await Promise.resolve()});
 await click('Preview report');const preview=container.querySelector('.handoff-preview')!;expect(preview.textContent).toContain('Share this');expect(preview.textContent).not.toContain('Keep private');expect(preview.textContent).toContain('Test version');expect(preview.textContent).toContain('Anyone with its link');
 await click('Publish approved report');expect(publishFeedbackReport).toHaveBeenCalledWith({packId:'room',sessionId:'session',approvedTaskIds:['one']});expect(container.textContent).toContain('available in the product workspace');
 await click('Revoke report');expect(revokeFeedbackReport).toHaveBeenCalledWith({sessionId:'session',reportId:'report-id'});expect(container.textContent).not.toContain('Report published');
 act(()=>root.unmount());container.remove();
});
