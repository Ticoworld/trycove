// @vitest-environment jsdom
import React, {act} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {TrialStudio} from '../app/trials/rooms/[packId]/sessions/[sessionId]/trial-studio';
import {saveGuidedTrialStep} from '../app/trials/rooms/[packId]/sessions/[sessionId]/actions';
import {DefinitionSchema} from '../lib/trials/room-definitions';
vi.mock('../app/trials/rooms/[packId]/sessions/[sessionId]/actions',()=>({saveGuidedTrialStep:vi.fn(),finishGuidedTrial:vi.fn()}));
vi.mock('motion/react',async()=>{const React=await import('react');const element=(tag:string)=>({children,initial,animate,exit,transition,whileHover,whileTap,...props}:any)=>React.createElement(tag,props,children);return {motion:{button:element('button'),section:element('section'),div:element('div')},AnimatePresence:({children}:any)=>children,useReducedMotion:()=>true}});
const definition=DefinitionSchema.parse({id:'fixture',version:'1',product:{id:'p',name:'Fixture'},application:{name:'Fixture',url:'https://example.com',network:'Test',version:'1'},tasks:[{id:'one',title:'First',instructions:'Try',observe:['Notice']},{id:'two',title:'Second',instructions:'Try again',observe:['Notice']}],safety:['Use test data']});
let root:Root,container:HTMLDivElement;
const button=(name:string)=>{const b=Array.from(container.querySelectorAll('button')).find(x=>x.textContent?.includes(name));if(!b)throw Error('missing button '+name);return b};
async function click(name:string){await act(async()=>{button(name).click();await Promise.resolve();await Promise.resolve()})}
beforeEach(()=>{Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});vi.useFakeTimers();vi.mocked(saveGuidedTrialStep).mockReset().mockResolvedValue(undefined);container=document.createElement('div');document.body.append(container);root=createRoot(container);act(()=>root.render(<TrialStudio packId="fixture" sessionId="fixture" definition={definition} initialAnswers={{}} finished={false} receiptIntact/>))});
afterEach(()=>{act(()=>root.unmount());container.remove();vi.useRealTimers()});
describe('tester autosave and recovery',()=>{
 it('saves outcomes, retries failure, debounces notes and allows navigation after recovery',async()=>{
  vi.mocked(saveGuidedTrialStep).mockRejectedValueOnce(new Error('offline'));
  await click('Something failed');expect(container.textContent).toContain('Could not save');
  await click('Retry');expect(container.textContent).toContain('Saved privately');
  const textarea=container.querySelector('textarea')!;const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!;
  act(()=>{setter.call(textarea,'Recovered note');textarea.dispatchEvent(new Event('input',{bubbles:true}))});
  const leaving=new Event('beforeunload',{cancelable:true});window.dispatchEvent(leaving);expect(leaving.defaultPrevented).toBe(true);
  await act(async()=>{await vi.advanceTimersByTimeAsync(700)});
  expect(vi.mocked(saveGuidedTrialStep).mock.calls.at(-1)?.[0].get('note')).toBe('Recovered note');
  await click('Continue');expect(container.textContent).toContain('Second');
  await click('Back');expect((container.querySelector('textarea') as HTMLTextAreaElement).value).toBe('Recovered note');
 });
 it('resumes at the first unanswered step and counts skipped answers',()=>{
  act(()=>root.render(<TrialStudio packId="fixture" sessionId="new" definition={definition} initialAnswers={{one:{status:'skipped',note:'Later'}}} finished={false} receiptIntact/>));
  // A new session normally remounts the studio; reproduce that explicitly.
  act(()=>root.unmount());root=createRoot(container);act(()=>root.render(<TrialStudio packId="fixture" sessionId="new" definition={definition} initialAnswers={{one:{status:'skipped',note:'Later'}}} finished={false} receiptIntact/>));
  expect(container.textContent).toContain('Second');expect(container.textContent).toContain('1 answered');
 });
});
