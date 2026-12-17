// Bộ nét thống nhất, mỗi loại thao tác có biểu tượng riêng.
const paths={
 setup:'M6 2h9l4 4v16H6zM14 2v5h5M9 11h7M9 15h7M9 19h4',
 new:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 8v8M8 12h8',
 generate:'M3 19 15 7l3 3L6 22zM13 9l3 3M5 2v6M2 5h6M19 2v4M17 4h4M20 16v6M17 19h6',
 folder:'M3 6h7l2 3h9v11H3zM3 6V4h7l2 2',
 upload:'M9 13l6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l8-8M7 15l8-8M20 15v7M17 18h6',
 audio:'M3 9h4l5-5v16l-5-5H3zM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14',
 export:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
 print:'M6 9V3h12v6M6 18H3V9h18v9h-3M6 14h12v8H6zM17 12h1',
 share:'M8 12l8-6M8 12l8 6M6 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6M18 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6M18 16a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
 backup:'M4 6c0-4 16-4 16 0s-16 4-16 0v12c0 3 10 4 13 2M4 12c0 3 8 4 12 3M20 12v9m-3-3 3 3 3-3',
 restore:'M4 6c0-4 16-4 16 0s-16 4-16 0v12c0 3 9 4 12 2M4 12c0 3 8 4 12 3M20 21v-9m-3 3 3-3 3 3',
 undo:'M8 4 3 9l5 5M3 9h10a7 7 0 0 1 0 14',redo:'M16 4l5 5-5 5M21 9H11a7 7 0 0 0 0 14',
 find:'M10 3a6 6 0 1 0 0 12 6 6 0 0 0 0-12M14 14l7 7M3 21h8m-3-3 3 3-3 3',
 replace:'M3 5h10M10 2l3 3-3 3M21 19H11m3-3-3 3 3 3M4 11l3 7m-3-3h5M18 9V3h3',
 metadata:'M4 7h16M4 17h16M8 4v6M16 14v6',history:'M3 10V4m0 6h6M3 10a9 9 0 1 1 1 9M12 7v5l4 2',
 marking:'M5 3h14v18H5zM8 7h8M8 12l2 2 5-5M8 18h8',student:'M2 8l10-5 10 5-10 5zM6 10v7c4 3 8 3 12 0v-7M22 8v9',
 teacher:'M2 11s4-6 10-6 10 6 10 6-4 6-10 6S2 11 2 11M12 8a3 3 0 1 0 0 6 3 3 0 0 0 0-6M16 21l2 2 4-5',
 matrix:'M3 3h18v18H3zM3 9h18M9 3v18M15 9v12M3 15h18',ai:'M3 3h18v14H8l-5 4zM12 6l1 3 3 1-3 1-1 3-1-3-3-1 3-1z',
 'subject-library': 'M4 4h16v16H4zM8 9h8M8 14h5',
 formula:'M18 4H6l7 8-7 8h12',table:'M3 3h18v18H3zM3 8h18M9 8v13M15 8v13',media:'M3 4h16v13H3zM3 13l4-4 5 5 3-3 4 4M8 7h.01M17 21l5-3-5-3z',
 image:'M3 4h18v16H3zM3 15l5-5 5 5 3-3 5 5M8 7h.01',sketch:'M4 20l4-1L20 7l-3-3L5 16zM14 7l3 3M3 22h18',geometry:'M4 20V4m-2 3 2-3 2 3M4 20h16m-3-2 3 2-3 2M7 16l5-8 5 8z',
 heading:'M5 2h14v20H5zM5 8h14M8 5h8M8 12h8M8 16h5',question:'M4 3h16v18H4zM9 8a3 3 0 1 1 4 3c-1 1-1 1-1 3M12 17h.01',paragraph:'M20 4H10a5 5 0 0 0 0 10h2M12 4v17M17 4v17',
 link:'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',break:'M4 2h16v7H4zM4 15h16v7H4zM2 12h20',rule:'M3 12h18',
 bank:'M3 4h18v5H3zM5 9v12h14V9M9 13h6M9 17h6',door:'M4 21h16M6 21V3h12v18M14 12h.01',analytics:'M3 3v18h18M7 16l4-6 4 3 6-9',omr:'M4 3h16v18H4zM8 7h1M12 7h1M16 7h1M8 12h1M12 12h1M16 12h1M8 17h1M12 17h1M16 17h1',
 check:'M4 12l5 5L20 6',review:'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14M15 15l6 6M7 10l2 2 4-5',quote:'M4 4h6v8H5c0 4 3 5 5 5M14 4h6v8h-5c0 4 3 5 5 5',extract:'M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5M7 8h10M7 12h10M7 16h6',
 memory:'M9 21h6M9 17v-2a7 7 0 1 1 6 0v2zM10 8l2 2 3-3',plug:'M8 3v5M16 3v5M5 8h14v3a7 7 0 0 1-7 7v4M8 8v3M16 8v3',
 duplicate:'M8 8h12v12H8zM4 16H3V3h13v1',moveUp:'M12 19V5M6 11l6-6 6 6',moveDown:'M12 5v14M6 13l6 6 6-6',
 layout:'M3 4h18v16H3zM12 4v16M6 8h3M6 12h3M15 8h3M15 12h3',
 sidebar:'M3 4h18v16H3zM9 4v16M5.5 8h1.5M5.5 12h1.5',
 shortcuts:'M2 6h20v12H2zM6 10h2M10 10h2M14 10h4M6 14h12',
 shuffle:'M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5',
 grid:'M3 3h18v18H3zM9 3v18M15 3v18M3 9h18M3 15h18',
 more:'M5 12h.01M12 12h.01M19 12h.01',
};
paths['align-left']='M3 5h18M3 10h12M3 15h18M3 20h12';
paths['align-center']='M3 5h18M6 10h12M3 15h18M6 20h12';
paths['align-right']='M3 5h18M9 10h12M3 15h18M9 20h12';
paths['bullet-list']='M4 6h.01M9 6h12M4 12h.01M9 12h12M4 18h.01M9 18h12';
paths['number-list']='M10 6h11M10 12h11M10 18h11M4 6h1v4M4 10h2M6 18H4c0-1 2-2 2-3s-1-1.5-2-1';
paths['open-exam']='M14 3h7v7M21 3l-11 11M10 4H4v16h16v-6';
paths['library-rename']='M4 20l4-1L20 7l-3-3L5 16zM14 7l3 3M3 22h18';
paths['library-share']='M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8M17 4a4 4 0 0 1 0 8M22 21v-2a4 4 0 0 0-3-4';
paths['delete-exam']='M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7';
const names={'studio-layout':'setup',layout:'layout',new:'new',generate:'generate',library:'folder','import-doc':'upload','exam-audio':'audio','insert-audio':'audio',export:'export','open-variant-studio':'grid',print:'print','print-exam':'print',share:'share','backup-local':'backup','import-backup':'restore',undo:'undo',redo:'redo','studio-replace':'find',replace:'replace','question-meta':'metadata','toggle-approve-question':'check','duplicate-question':'duplicate','quick-move-up':'moveUp','quick-move-down':'moveDown','save-to-bank':'bank',history:'history','shortcuts-help':'shortcuts','toggle-left':'sidebar','scroll-marking':'marking','view-student':'student','view-teacher':'teacher',matrix:'matrix','toggle-ai':'ai',formula:'formula','subject-library':'subject-library','studio-table':'table','insert-table':'table','studio-media':'image','insert-image':'image','studio-sketch':'sketch',geometry:'geometry',metadata:'heading','studio-question':'question','add-question':'question','add-essay':'paragraph','studio-paragraph':'paragraph','studio-link':'link','page-break':'break','studio-rule':'rule','question-bank':'bank','exam-rooms':'door','exam-analytics':'analytics','export-omr-student':'omr','check-all':'check','ai-check':'review',quotes:'quote',extract:'extract',memory:'memory',connections:'plug'};
export function menuIcon(action){const name=names[action]||(paths[action]?action:'more');return `<svg class="ico" data-menu-icon="${name}" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;}
