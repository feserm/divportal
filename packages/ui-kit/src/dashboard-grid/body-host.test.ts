import { describe, expect, it } from 'vitest';
import { BodyHost, type HostNode } from './body-host.ts';

class Fake implements HostNode<Fake> {
  parentNode: Fake | null = null;
  children: Fake[] = [];
  readonly name: string;
  constructor(name: string) {
    this.name = name;
  }
  appendChild(child: Fake) {
    child.parentNode?.children.splice(child.parentNode.children.indexOf(child), 1);
    child.parentNode = this;
    this.children.push(child);
  }
}
const names = (node: Fake) => node.children.map((child) => child.name);

describe('BodyHost', () => {
  it('keeps the same element through a remount: the body is moved, never created again', () => {
    const host = new BodyHost<Fake>();
    const home = new Fake('home');
    const body = new Fake('body');
    home.appendChild(body);
    host.home(home);
    host.stage('a', body);
    const first = new Fake('first');
    const releaseFirst = host.slot('a', first);
    releaseFirst();
    const second = new Fake('second');
    host.slot('a', second);
    expect(second.children[0]).toBe(body);
    expect(first.children).toEqual([]);
  });

  it('lets a slot that arrives before the old one is released keep the body', () => {
    const host = new BodyHost<Fake>();
    const home = new Fake('home');
    const body = new Fake('body');
    home.appendChild(body);
    host.home(home);
    host.stage('a', body);
    const older = new Fake('older');
    const releaseOlder = host.slot('a', older);
    const newer = new Fake('newer');
    host.slot('a', newer);
    releaseOlder();
    expect(names(newer)).toEqual(['body']);
    expect(names(home)).toEqual([]);
  });
});
