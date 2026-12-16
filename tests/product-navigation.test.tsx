// @vitest-environment jsdom
import React, {act} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {MapExplorer} from '../app/map/world-explorer';
import {CatalogFilters} from '../app/projects/catalog-filters';
import {PassportSections, passportSectionHref} from '../app/projects/[id]/passport-sections';
import {ResultsTabs} from '../app/results/results-tabs';
import {SiteNav} from '../app/site-nav';
import {PROBLEM_DOMAINS} from '../lib/problem-map';

const router = vi.hoisted(() => ({push: vi.fn(), replace: vi.fn()}));

// Model the App Router rerendering these hooks after a same-page navigation.
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
  usePathname: () => window.location.pathname,
  useRouter: () => router,
}));
vi.mock('next/link', () => ({
  default: ({children, href, ...props}: {children: React.ReactNode; href: string}) =>
    <a href={href} {...props}>{children}</a>,
}));

let root: Root;
let container: HTMLDivElement;
const domains = PROBLEM_DOMAINS.map(({slug, title, summary}) => ({slug, title, summary}));
function render(element: React.ReactNode) {act(() => root.render(element));}
function click(element: Element) {
  act(() => element.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true})));
}

beforeEach(() => {
  Object.assign(globalThis, {IS_REACT_ACT_ENVIRONMENT: true});
  window.history.replaceState(null, '', '/');
  window.matchMedia = vi.fn().mockReturnValue({matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn()});
  window.scrollTo = vi.fn();
  HTMLElement.prototype.scrollTo = vi.fn();
  container = document.createElement('div');
  container.addEventListener('click', event => event.preventDefault());
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('product navigation', () => {
  it('returns the map to its full view after a same-page link changes the URL', () => {
    window.history.replaceState(null, '', '/map?region=payments-checkout&project=example');
    const map = <MapExplorer domains={domains} products={[]} />;
    render(map);
    expect(container.textContent).toContain('Payments & Fiber');
    window.history.replaceState(null, '', '/map');
    render(<MapExplorer domains={domains} products={[]} />);
    expect(container.querySelector('.map-panel h2')).toBeNull();
    expect(container.querySelector('.map-panel')?.classList.contains('panel-open')).toBe(false);
  });

  it('keeps Results content aligned with same-page navigation and tab clicks', () => {
    window.history.replaceState(null, '', '/results?view=technical');
    const tabs = () => <ResultsTabs initialView="technical" feedback="Feedback" connections="Connections" technical="Receipts" />;
    render(tabs());
    expect(container.querySelector('#technical-executions')?.hasAttribute('hidden')).toBe(false);
    window.history.replaceState(null, '', '/results');
    render(tabs());
    expect(container.querySelector('#product-testing')?.hasAttribute('hidden')).toBe(false);
    click(container.querySelector('a[href="?view=connections"]')!);
    expect(window.location.search).toBe('?view=connections');
    expect(container.querySelector('#builder-connections')?.hasAttribute('hidden')).toBe(false);
  });

  it('clears catalog filters when the main navigation returns to the catalog', () => {
    window.history.replaceState(null, '', '/projects?category=Fiber');
    const filters = (category: string) => <CatalogFilters productCategories={['Fiber']}
      needCategories={[]} productCategory={category} needCategory="" query="" />;
    render(filters('Fiber'));
    expect(container.querySelector('input[name="category"]')?.getAttribute('value')).toBe('Fiber');
    window.history.replaceState(null, '', '/projects');
    render(filters(''));
    expect(container.querySelector('input[name="category"]')?.getAttribute('value')).toBe('');
  });

  it('preserves newer catalog input when a previous search navigation completes', () => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/projects?q=pay');
    const filters = () => <CatalogFilters productCategories={[]}
      needCategories={[]} productCategory="" needCategory="" query="pay" />;
    render(filters());
    const input = container.querySelector('input[name="q"]') as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    function type(value: string) {
      act(() => {setValue.call(input, value); input.dispatchEvent(new Event('input', {bubbles: true}));});
    }
    type('paym');
    act(() => vi.advanceTimersByTime(350));
    expect(router.replace).toHaveBeenCalledWith('/projects?q=paym', {scroll: false});
    type('payment');
    window.history.replaceState(null, '', '/projects?q=paym');
    render(filters());
    expect(input.value).toBe('payment');
    act(() => vi.advanceTimersByTime(350));
    expect(router.replace).toHaveBeenLastCalledWith('/projects?q=payment', {scroll: false});
  });

  it('offers every Passport section and preserves the selected map area on return', () => {
    render(<PassportSections id="example" district="payments-checkout" view="evidence" />);
    expect(Array.from(container.querySelectorAll('a'), a => a.textContent)).toEqual(['Overview', 'Connections', 'Trials', 'Evidence']);
    expect(container.querySelector('a[aria-current="page"]')?.textContent).toBe('Evidence');
    expect(container.querySelector('a[href="/projects/example?region=payments-checkout"]')?.textContent).toBe('Overview');
    expect(passportSectionHref('example', undefined, 'overview')).toBe('/projects/example');
    expect(passportSectionHref('a/b', 'payments-checkout', 'trials')).toBe('/projects/a%2Fb?region=payments-checkout&view=trials');
  });

  it('closes the mobile menu even when the selected link is the current page', () => {
    window.history.replaceState(null, '', '/map');
    render(<SiteNav />);
    const menu = container.querySelector('details')!;
    menu.open = true;
    click(menu.querySelector('a[href="/map"]')!);
    expect(menu.open).toBe(false);
  });
});
