// Chargé avant l'affichage, pour éviter un flash clair en mode sombre.
try { if (JSON.parse(localStorage.getItem('seance')).dark) document.documentElement.classList.add('dark'); } catch { /* premier lancement */ }
