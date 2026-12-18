import { create } from 'zustand';
import { persist,createJSONStorage } from 'zustand/middleware';
type UiState={theme:'light'|'dark';sidebarOpen:boolean;setTheme:(theme:'light'|'dark')=>void;toggleSidebar:()=>void;closeSidebar:()=>void};
export const useUiStore=create<UiState>()(persist((set)=>({theme:'light',sidebarOpen:false,setTheme:(theme)=>set({theme}),toggleSidebar:()=>set(s=>({sidebarOpen:!s.sidebarOpen})),closeSidebar:()=>set({sidebarOpen:false})}),{name:'blanket-run-ui',storage:createJSONStorage(()=>localStorage),partialize:(s)=>({theme:s.theme,sidebarOpen:false})}));
