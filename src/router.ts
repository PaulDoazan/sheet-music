import { createRouter, createWebHashHistory } from 'vue-router'

// Hash history : GitHub Pages ne sait pas réécrire les URL d'une SPA.
export default createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'home', component: () => import('./features/home/HomeView.vue') },
    {
      path: '/read',
      name: 'read',
      component: () => import('./features/reading/views/ReadingChoiceView.vue'),
      // anciens liens vers le menu de lecture (avec réglages) : menu Mélodie
      beforeEnter: (to) => (Object.keys(to.query).length ? { name: 'melody', query: to.query } : true),
    },
    { path: '/read/melody', name: 'melody', component: () => import('./features/reading/views/MenuView.vue') },
    { path: '/play', name: 'play', component: () => import('./features/reading/views/GameView.vue') },
    { path: '/read/rhythm', name: 'rhythm', component: () => import('./features/rhythm/views/RhythmMenuView.vue') },
    { path: '/play/rhythm', name: 'rhythm-play', component: () => import('./features/rhythm/views/RhythmGameView.vue') },
    { path: '/scores', name: 'scores', component: () => import('./features/editor/views/ScoresView.vue') },
    { path: '/scores/:id', name: 'editor', component: () => import('./features/editor/views/EditorView.vue') },
    { path: '/:pathMatch(.*)*', redirect: { name: 'home' } },
  ],
})
