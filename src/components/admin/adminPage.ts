import { createContext } from 'react';

/* назва відкритого розділу адмінки (AdminShell) — AdminSection з тією ж назвою ховає свій заголовок (лишається для
   читачів екрана), щоб «Новини» не стояли двічі поспіль: великим над карткою й ще раз у картці */
export const AdminPage = createContext('');
