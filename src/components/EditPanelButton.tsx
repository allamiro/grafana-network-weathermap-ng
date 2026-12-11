import React, { useEffect, useState } from 'react';
import { Button } from '@grafana/ui';
import { config, getBackendSrv, locationService } from '@grafana/runtime';

// Grafana's own rule for a dashboard UID: letters, digits, - and _, at most 40.
const DASHBOARD_UID = /^[A-Za-z0-9_-]{1,40}$/;

/**
 * Whether the org role alone lets this user edit dashboards. Only the answer
 * when the dashboard's own permissions can't be read: an unsaved dashboard, or
 * a failed request. A Grafana server admin who is a Viewer in this org can't
 * edit, so isGrafanaAdmin doesn't count.
 */
const orgRoleCanEdit = (): boolean => {
  const role = config.bootData?.user?.orgRole;
  return role === 'Admin' || role === 'Editor';
};

interface DashboardResponse {
  dashboard?: { editable?: boolean };
  meta?: { canEdit?: boolean };
}

/**
 * Whether this user can edit the dashboard, or undefined while that is being
 * read. The org role isn't enough: folder and dashboard permissions can take
 * editing away from an Editor or give it to a Viewer, and a dashboard saved
 * with editable: false can't be edited by anyone until it is made editable.
 * Grafana's dashboard API answers all of that in meta.canEdit, except
 * editable, which is in the dashboard itself. It is read once, on mount.
 */
const useCanEditDashboard = (uid: string | undefined): boolean | undefined => {
  const [canEdit, setCanEdit] = useState<boolean | undefined>(() => (uid ? undefined : orgRoleCanEdit()));
  useEffect(() => {
    if (!uid) {
      return;
    }
    let mounted = true;
    getBackendSrv()
      .get<DashboardResponse>(`/api/dashboards/uid/${uid}`, undefined, undefined, { showErrorAlert: false })
      .then((res) => {
        const metaCanEdit = res?.meta?.canEdit;
        if (mounted) {
          setCanEdit(
            typeof metaCanEdit === 'boolean' ? metaCanEdit && res?.dashboard?.editable !== false : orgRoleCanEdit()
          );
        }
      })
      .catch(() => {
        if (mounted) {
          setCanEdit(orgRoleCanEdit());
        }
      });
    return () => {
      mounted = false;
    };
  }, [uid]);
  return canEdit;
};

interface Props {
  panelId: number;
  /** The dashboard's UID, as ${__dashboard.uid} gives it; anything else is treated as an unsaved dashboard. */
  dashboardUid: string;
}

/**
 * Opens this panel in the panel editor. Shown under the empty map message to
 * someone who can edit the dashboard; nothing for anyone else, and nothing
 * while that is still being read, so a button never appears and then goes.
 */
export const EditPanelButton = ({ panelId, dashboardUid }: Props) => {
  const canEdit = useCanEditDashboard(DASHBOARD_UID.test(dashboardUid) ? dashboardUid : undefined);
  if (!canEdit) {
    return null;
  }
  return (
    <Button variant="primary" fill="text" icon="pen" onClick={() => locationService.partial({ editPanel: panelId })}>
      Edit panel
    </Button>
  );
};
