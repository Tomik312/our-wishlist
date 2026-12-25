import {createStrictAppChannelHandler,strictAppConfigFromEnv} from '../../server/strict-app/channel-handler.mjs';
export default {fetch:createStrictAppChannelHandler(strictAppConfigFromEnv(process.env))};
