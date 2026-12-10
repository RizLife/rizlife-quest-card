// The scripts are classic scripts because existing templates call global handlers.
(() => {
  const shared = ['profile-crop.js', 'live-sync.js', 'review-sync.js', 'quest-card.js', 'evidence-upload.js', 'task-evidence.js', 'leaderboard.js', 'scholar-motion.js', 'scholar-rewards.js'];
  const teacher = ['teacher-notifications.js', 'faculty-workspace.js', 'faculty-pages.js', 'teaching-workspace.js', 'student-reviews.js', 'class-flow.js', 'enrollment-workspace.js', 'student-transfer.js', 'rewards-management.js'];
  const assets = new Map();

  function loadOnce(path, mount) {
    if (assets.has(path)) return assets.get(path);
    const pending = new Promise((resolve, reject) => mount(resolve, reject)).catch(() => {
      assets.delete(path);
      throw new Error('Workspace resources could not load. Check your connection and try again.');
    });
    assets.set(path, pending);
    return pending;
  }

  function loadStyles(...scopes) {
    return [...document.querySelectorAll('link[data-portal-style]')]
      .filter(link => scopes.includes(link.dataset.portalStyle))
      .map(link => loadOnce(link.dataset.href, (resolve, reject) => {
        link.onload = resolve;
        link.onerror = () => { link.removeAttribute('href'); reject(); };
        link.href = link.dataset.href;
      }));
  }

  function loadScripts(paths) {
    return paths.map(path => loadOnce(path, (resolve, reject) => {
      const script = document.createElement('script');
      script.async = false;
      script.onload = resolve;
      script.onerror = () => { script.remove(); reject(); };
      script.src = path;
      document.head.append(script);
    }));
  }

  window.loadRizLifePortal = async role => {
    const scripts = [...shared, ...(role === 'teacher' ? teacher : ['class-members.js'])];
    await Promise.all([...loadStyles('shared',role), ...loadScripts(scripts)]);
  };
  window.loadRizLifeTasks = () => Promise.all([...loadStyles('tasks'), ...loadScripts(['task-workspace.js'])]);
  window.loadRizLifeAdministration = () => Promise.all([...loadStyles('administration'), ...loadScripts(['staff-administration.js'])]);

  // A verified session can start fetching role assets before app.js finishes parsing.
  window.rizlifeSessionProbe?.then(({response,result}) => {
    const role=response?.ok&&result?.user?.role;
    if(role==='teacher'||role==='student')window.loadRizLifePortal(role).catch(()=>{});
  });
})();
