import * as Dialog from '@radix-ui/react-dialog';
import { useStrings } from '../i18n/ui';
import { useUiStore } from '../store/ui';
import { CaptureBar } from './CaptureBar';
import { XIcon } from './icons';
import sheet from './Sheet.module.css';
import styles from './CaptureSheet.module.css';

/**
 * Mobile "+" capture: the same grammar bar as the current route
 * (dates, #tags,
 * /projects parse live and route the task), in a sheet — not the
 * full editor. Detailed fill is one tap from the bar and opens the
 * editor above this sheet; cancelling returns here with the raw
 * text intact, saving clears and closes it.
 */
export function CaptureSheet() {
  const s = useStrings();
  const open = useUiStore((st) => st.captureSheetOpen);
  const setOpen = useUiStore((st) => st.setCaptureSheetOpen);
  const route = useUiStore((st) => st.route);
  const library = useUiStore((st) => st.library);
  // Destination follows the route the + was tapped on: Library
  // captures wait in the library (in the open project, if any),
  // Today captures land on today's desk. Settings keeps Today.
  const focusToday = route.kind !== 'library';
  const defaultProject =
    route.kind === 'library' && library.projectFilter.kind === 'project'
      ? library.projectFilter.name
      : undefined;
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className={sheet.overlay} />
        <Dialog.Content className={sheet.sheet} aria-describedby={undefined}>
          <div className={sheet.grabber} aria-hidden />
          <div className={sheet.head}>
            <Dialog.Title asChild>
              <h2>{s.quickCapture}</h2>
            </Dialog.Title>
            <Dialog.Close className={sheet.closeBtn} aria-label={s.close}>
              <XIcon />
            </Dialog.Close>
          </div>
          <div className={`${sheet.body} ${styles.body}`}>
            <CaptureBar
              focusToday={focusToday}
              defaultProject={defaultProject}
              // eslint-disable-next-line jsx-a11y/no-autofocus -- user tapped + to capture; input is the point
              autoFocus
              onSubmitted={() => setOpen(false)}
              onCleared={() => setOpen(false)}
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
