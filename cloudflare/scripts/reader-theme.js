(() => {
    const root = document.documentElement;
    const color = document.querySelector('meta[name="theme-color"]');
    try {
        const saved = localStorage.getItem('lavbe-theme');
        const system = matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day';
        root.dataset.theme = saved === 'day' || saved === 'night' ? saved : system;
        color.content = color.dataset[root.dataset.theme];
    } catch {
        root.dataset.theme = 'day';
    }
})();
