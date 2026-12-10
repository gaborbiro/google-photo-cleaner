// @vitest-environment jsdom
// What the page script reads from Google Photos' page to tell a sign-out from a change of Google's (page/rpc.ts).

import { describe, expect, it } from 'vitest';
import { readSignInSigns } from '../src/page/install';
import { NO_SIGNS } from '../src/page/rpc';

describe('the signs read from the page', () => {
  const page = (html: string, cookie = '') => {
    const doc = document.implementation.createHTMLDocument('Google Photos');
    doc.body.innerHTML = html;
    Object.defineProperty(doc, 'cookie', { get: () => cookie });
    return doc;
  };

  it("finds Google's account button, a sign-in link and the sign-in cookie by where they go and their names, never reading a value", () => {
    expect(readSignInSigns(page('<a href="https://accounts.google.com/SignOutOptions?hl=en&continue=https://photos.google.com/" aria-label="Google Account">A</a>', 'NID=1; SAPISID=abc/xyz; OTZ=2')))
      .toEqual({ accountButton: true, signInLink: false, sessionCookie: true });
    expect(readSignInSigns(page('<a href="https://accounts.google.com/ServiceLogin?continue=https://photos.google.com/">Sign in</a>', 'NID=1')))
      .toEqual({ accountButton: false, signInLink: true, sessionCookie: false });
    expect(readSignInSigns(page('<a href="https://accounts.google.com/v3/signin/identifier">Anmelden</a>', '__Secure-3PAPISID=x')))
      .toEqual({ accountButton: false, signInLink: true, sessionCookie: true });
    // A cookie whose name only ends in SAPISID is another one.
    expect(readSignInSigns(page('<p>Photos</p>', 'XSAPISID=1'))).toEqual(NO_SIGNS);
  });
});
