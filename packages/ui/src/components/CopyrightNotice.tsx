import { useState } from 'react';

export function CopyrightNotice() {
  const [showBuild, setShowBuild] = useState(false);
  const copyright = `\u00A9 ${new Date().getFullYear()} GEWIS`;
  const build = ['build-branch', 'build-commit']
    .map((name) => document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content)
    .filter(Boolean)
    .join('#');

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
