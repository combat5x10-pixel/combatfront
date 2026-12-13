// Build flag only: the start-up path must not load the campaign group.
export const IS_CAMPAIGN_PREVIEW=typeof __CAMPAIGN_PREVIEW__!=='undefined'&&__CAMPAIGN_PREVIEW__
