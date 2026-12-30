import { useState } from 'react';

function readMeta(name: string) {
  return document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content;
}

export function CopyrightNotice() {
  const [showBuild, setShowBuild] = useState(false);
  const copyright = `\u00A9 ${new Date().getFullYear()} GEWIS`;
  const source = [readMeta('build-branch'), readMeta('build-commit')].filter(Boolean).join('#');
  const build = [readMeta('build-version'), source].filter(Boolean).join(' ');

  if (!build) return copyright;

  return (
    <button
      className="cursor-pointer text-left break-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      onClick={() => setShowBuild((shown) => !shown)}
      type="button"
    >
      {showBuild ? build : copyright}
    </button>
  );
}
