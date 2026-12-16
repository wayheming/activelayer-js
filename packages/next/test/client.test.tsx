// @vitest-environment happy-dom
import { getHandle } from '@activelayer/signals';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActiveLayerSignals } from '../src/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('<ActiveLayerSignals />', () => {
  it('renders the three fields into the server HTML', () => {
    const html = renderToString(
      <form>
        <ActiveLayerSignals />
      </form>,
    );
    expect(html).toContain('name="al_hp_email"');
    expect(html).toContain('name="activelayer_behavioral_signals"');
    expect(html).toContain('name="activelayer_env_signals"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('tabindex="-1"');
  });

  it('hides the fields with a class and, by default, an inline style', () => {
    const html = renderToString(
      <form>
        <ActiveLayerSignals />
      </form>,
    );
    expect(html.match(/activelayer-offscreen/g)).toHaveLength(4);
    expect(html).toContain('style="position:absolute');
  });

  it('renders no inline style with inlineStyle={false}, for a strict style-src', () => {
    const html = renderToString(
      <form>
        <ActiveLayerSignals inlineStyle={false} />
      </form>,
    );
    expect(html).not.toContain('style=');
    expect(html.match(/activelayer-offscreen/g)).toHaveLength(4);
    expect(html).toContain('class="activelayer-hp-wrap activelayer-offscreen"');
  });

  it('hides the fields through the CSSOM once it runs, which a CSP does not block', async () => {
    await act(async () => {
      root.render(
        <form>
          <ActiveLayerSignals inlineStyle={false} />
        </form>,
      );
    });
    const wrappers = container.querySelectorAll<HTMLElement>('.activelayer-offscreen');
    expect(wrappers).toHaveLength(4);
    for (const wrapper of wrappers) {
      expect(wrapper.style.getPropertyValue('position')).toBe('absolute');
      expect(wrapper.style.getPropertyPriority('left')).toBe('important');
    }
  });

  it('attaches the collector to the surrounding form and fills the fields in', async () => {
    await act(async () => {
      root.render(
        <form>
          <input name="email" />
          <ActiveLayerSignals />
          <button type="submit">Send</button>
        </form>,
      );
    });

    const form = container.querySelector('form') as HTMLFormElement;
    const handle = getHandle(form);
    expect(handle).toBeDefined();
    // The component renders the fields; the collector adds none.
    expect(form.querySelectorAll('input')).toHaveLength(4);

    await act(async () => {
      await handle?.ready;
    });
    form.dispatchEvent(new Event('submit', { cancelable: true }));

    const value = (name: string): string =>
      (form.querySelector(`input[name="${name}"]`) as HTMLInputElement).value;
    expect(JSON.parse(value('activelayer_behavioral_signals'))).toHaveProperty('form_submit');
    expect(JSON.parse(value('activelayer_env_signals'))).toHaveProperty('check_timestamp');
    expect(value('al_hp_email')).toBe('');
  });

  it('renders only the signals that are switched on', async () => {
    await act(async () => {
      root.render(
        <form>
          <ActiveLayerSignals behavioral={false} environment={false} />
        </form>,
      );
    });
    const form = container.querySelector('form') as HTMLFormElement;
    expect(form.querySelectorAll('input')).toHaveLength(1);
    expect(form.querySelector('input')?.name).toBe('al_hp_email');
  });

  it('detaches on unmount', async () => {
    await act(async () => {
      root.render(
        <form>
          <ActiveLayerSignals />
        </form>,
      );
    });
    const form = container.querySelector('form') as HTMLFormElement;
    expect(getHandle(form)).toBeDefined();

    act(() => root.unmount());
    expect(getHandle(form)).toBeUndefined();
    root = createRoot(container);
  });

  it('warns when it is not inside a form', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await act(async () => {
      root.render(<ActiveLayerSignals />);
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('inside a <form>'));
    warn.mockRestore();
  });
});
