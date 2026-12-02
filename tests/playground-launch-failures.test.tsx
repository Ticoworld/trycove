// @vitest-environment jsdom
import React, {act} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {PlaygroundLaunch} from '../app/trials/rooms/[packId]/sessions/[sessionId]/playground-launch';
import {beginPlayground} from '../app/trials/rooms/[packId]/sessions/[sessionId]/actions';

vi.mock('../app/trials/rooms/[packId]/sessions/[sessionId]/actions',()=>({beginPlayground:vi.fn()}));
let root:Root; let container:HTMLDivElement;
const popup={closed:false,postMessage:vi.fn(),location:{assign:vi.fn()}};
beforeEach(()=>{Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});vi.useFakeTimers();vi.spyOn(window,'open').mockReturnValue(popup as unknown as Window);container=document.createElement('div');document.body.append(container);root=createRoot(container);act(()=>root.render(<PlaygroundLaunch packId="fixture" sessionId="fixture" launchUrl="https://example.com/app" label="Open app"/>));});
afterEach(()=>{act(()=>root.unmount());container.remove();vi.restoreAllMocks();vi.useRealTimers();});
async function open(){await act(async()=>{container.querySelector('button')!.click();await Promise.resolve();});}
describe('prepared access failures',()=>{
 it('offers retry after a connection failure without exposing the underlying error',async()=>{vi.mocked(beginPlayground).mockRejectedValueOnce(new Error('private fixture secret'));await open();expect(container.querySelector('[role=alert]')?.textContent).toContain('Check the connection and retry');expect(container.textContent).toContain('Retry or resume access');expect(container.textContent).not.toContain('private fixture secret');expect(container.textContent).not.toContain('Access confirmed');});
 it('times out without confirming access and permits retry',async()=>{vi.mocked(beginPlayground).mockImplementationOnce(()=>new Promise(()=>{}));await open();expect(container.querySelector('button')?.disabled).toBe(true);await act(async()=>{vi.advanceTimersByTime(60000);});expect(container.querySelector('[role=alert]')?.textContent).toContain('did not confirm access in time');expect(container.textContent).toContain('Retry or resume access');expect(container.textContent).not.toContain('Access confirmed');expect(Array.from(container.querySelectorAll('button')).some(button=>!button.disabled)).toBe(true);});
});
