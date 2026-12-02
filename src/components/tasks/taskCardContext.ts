import { createContext } from 'react';

/** 在「我的一天」页面内隐藏任务卡片右侧冗余的太阳徽标（页面本身已全部属于我的一天） */
export const HideMyDayBadgeContext = createContext(false);
