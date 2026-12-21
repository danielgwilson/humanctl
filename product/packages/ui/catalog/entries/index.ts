// Every catalog entry, with the registry layer of its item. ui:catalog checks this list against registry.json.
import type { CatalogEntry } from '../types';
import tokens from './tokens';
import motion from './motion';
import icons from './icons';
import cn from './cn';
import postTypes from './post-types';
import boardTypes from './board-types';
import pressable from './pressable';
import button from './button';
import iconButton from './icon-button';
import textField from './text-field';
import segmentedControl from './segmented-control';
import contextMenuEntry from './context-menu';
import switchEntry from './switch';
import largeTitle from './large-title';
import navBar from './nav-bar';
import countRoll from './count-roll';
import pushScreen from './push-screen';
import newPill from './new-pill';
import pullMark from './pull-mark';
import notice from './notice';
import tabBar from './tab-bar';
import toast from './toast';
import countBadge from './count-badge';
import unreadDot from './unread-dot';
import avatarTile from './avatar-tile';
import groupedList from './grouped-list';
import listRow from './list-row';
import sheet from './sheet';
import emptyState from './empty-state';
import progressBar from './progress-bar';
import keyCap from './key-cap';
import searchBar from './search-bar';
import feedShell from './feed-shell';
import boardMarks from './board-marks';
import hiddenBar from './hidden-bar';
import hiddenRows from './hidden-rows';
import hiddenLocked from './hidden-locked';
import hiddenList from './hidden-list';
import feedSkeleton from './feed-skeleton';
import boardSkeleton from './board-skeleton';
import hiddenLock from './hidden-lock';
import postCard from './post-card';
import postText from './post-text';
import mediaViewer from './media-viewer';
import postDetails from './post-details';
import postMedia from './post-media';
import postMenu from './post-menu';
import tapback from './tapback';
import postPage from './post-page';
import postChart from './post-chart';
import postStats from './post-stats';
import postRows from './post-rows';
import postDiff from './post-diff';
import postProgress from './post-progress';
import answerButtons from './answer-buttons';
import answerSettle from './answer-settle';
import answerStrip from './answer-strip';
import settledAnswer from './settled-answer';
import swipeTray from './swipe-tray';
import replyField from './reply-field';
import reactions from './reactions';
import replyThread from './reply-thread';
import boardShell from './board-shell';
import boardCard from './board-card';
import boardAnswer from './board-answer';
import boardControls from './board-controls';
import boardDetails from './board-details';
import boardList from './board-list';
import boardTiles from './board-tiles';
import tasteTop from './taste-top';
import mailboxRow from './mailbox-row';
import tasteRow from './taste-row';
import tasteProfile from './taste-profile';
import runHandoff from './run-handoff';
import boardGrid from './board-grid';
import boardEnd from './board-end';
import sessionList from './session-list';
import voiceNote from './voice-note';
import voiceRecorder from './voice-recorder';
import talkButton from './talk-button';
import talkReport from './talk-report';
import boardPins from './board-pins';
import boardZoomPins from './board-zoom-pins';
import boardPinNote from './board-pin-note';
import boardPlacingBar from './board-placing-bar';
import selectBar from './select-bar';
import cardComments from './card-comments';
import boardResults from './board-results';
import boardSlip from './board-slip';
import settingsScreen from './settings-screen';
import themePicker from './theme-picker';
import accentPicker from './accent-picker';
import keyList from './key-list';
import searchScopes from './search-scopes';
import palette from './palette';
import keySheet from './key-sheet';
import tasteFilter from './taste-filter';

export interface Listed {
  layer: 'tokens' | 'motion' | 'icons' | 'lib' | 'primitives' | 'ios' | 'blocks';
  entry: CatalogEntry;
}

export const entries: Listed[] = [
  { layer: 'tokens', entry: tokens },
  { layer: 'motion', entry: motion },
  { layer: 'icons', entry: icons },
  { layer: 'lib', entry: cn },
  { layer: 'lib', entry: postTypes },
  { layer: 'lib', entry: boardTypes },
  { layer: 'primitives', entry: pressable },
  { layer: 'primitives', entry: button },
  { layer: 'primitives', entry: iconButton },
  { layer: 'primitives', entry: textField },
  { layer: 'primitives', entry: segmentedControl },
  { layer: 'primitives', entry: contextMenuEntry },
  { layer: 'primitives', entry: switchEntry },
  { layer: 'ios', entry: largeTitle },
  { layer: 'ios', entry: navBar },
  { layer: 'ios', entry: countRoll },
  { layer: 'ios', entry: pushScreen },
  { layer: 'ios', entry: newPill },
  { layer: 'ios', entry: pullMark },
  { layer: 'ios', entry: notice },
  { layer: 'ios', entry: tabBar },
  { layer: 'ios', entry: toast },
  { layer: 'ios', entry: countBadge },
  { layer: 'ios', entry: unreadDot },
  { layer: 'ios', entry: avatarTile },
  { layer: 'ios', entry: groupedList },
  { layer: 'ios', entry: listRow },
  { layer: 'ios', entry: sheet },
  { layer: 'ios', entry: emptyState },
  { layer: 'ios', entry: progressBar },
  { layer: 'ios', entry: keyCap },
  { layer: 'ios', entry: searchBar },
  { layer: 'blocks', entry: feedShell },
  { layer: 'blocks', entry: boardMarks },
  { layer: 'blocks', entry: hiddenBar },
  { layer: 'blocks', entry: hiddenRows },
  { layer: 'blocks', entry: hiddenLocked },
  { layer: 'blocks', entry: hiddenList },
  { layer: 'blocks', entry: feedSkeleton },
  { layer: 'blocks', entry: boardSkeleton },
  { layer: 'blocks', entry: hiddenLock },
  { layer: 'blocks', entry: postCard },
  { layer: 'blocks', entry: postText },
  { layer: 'blocks', entry: mediaViewer },
  { layer: 'blocks', entry: postDetails },
  { layer: 'blocks', entry: postMedia },
  { layer: 'blocks', entry: postMenu },
  { layer: 'blocks', entry: tapback },
  { layer: 'blocks', entry: postPage },
  { layer: 'blocks', entry: postChart },
  { layer: 'blocks', entry: postStats },
  { layer: 'blocks', entry: postRows },
  { layer: 'blocks', entry: postDiff },
  { layer: 'blocks', entry: postProgress },
  { layer: 'blocks', entry: answerButtons },
  { layer: 'blocks', entry: answerSettle },
  { layer: 'blocks', entry: answerStrip },
  { layer: 'blocks', entry: settledAnswer },
  { layer: 'blocks', entry: swipeTray },
  { layer: 'blocks', entry: replyField },
  { layer: 'blocks', entry: reactions },
  { layer: 'blocks', entry: replyThread },
  { layer: 'blocks', entry: boardShell },
  { layer: 'blocks', entry: boardCard },
  { layer: 'blocks', entry: boardAnswer },
  { layer: 'blocks', entry: boardControls },
  { layer: 'blocks', entry: boardDetails },
  { layer: 'blocks', entry: boardEnd },
  { layer: 'blocks', entry: boardPins },
  { layer: 'blocks', entry: boardZoomPins },
  { layer: 'blocks', entry: boardPinNote },
  { layer: 'blocks', entry: boardPlacingBar },
  { layer: 'blocks', entry: selectBar },
  { layer: 'blocks', entry: cardComments },
  { layer: 'blocks', entry: boardResults },
  { layer: 'blocks', entry: boardSlip },
  { layer: 'blocks', entry: boardList },
  { layer: 'blocks', entry: boardTiles },
  { layer: 'blocks', entry: tasteTop },
  { layer: 'blocks', entry: mailboxRow },
  { layer: 'blocks', entry: tasteRow },
  { layer: 'blocks', entry: tasteProfile },
  { layer: 'blocks', entry: runHandoff },
  { layer: 'blocks', entry: boardGrid },
  { layer: 'blocks', entry: sessionList },
  { layer: 'blocks', entry: voiceNote },
  { layer: 'blocks', entry: voiceRecorder },
  { layer: 'blocks', entry: talkButton },
  { layer: 'blocks', entry: talkReport },
  { layer: 'blocks', entry: settingsScreen },
  { layer: 'blocks', entry: themePicker },
  { layer: 'blocks', entry: accentPicker },
  { layer: 'blocks', entry: keyList },
  { layer: 'blocks', entry: searchScopes },
  { layer: 'blocks', entry: palette },
  { layer: 'blocks', entry: keySheet },
  { layer: 'blocks', entry: tasteFilter },
];
