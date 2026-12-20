import React from 'react';

// A small button's side room: Grafana's 8 px left its label touching the
// edges (#722).
export const SMALL_BUTTON_SIDES: React.CSSProperties = { paddingLeft: '12px', paddingRight: '12px' };

interface Props {
  title: string;
}

export const FormDivider = ({ title }: Props) => {
  return (
    <h6
      style={{
        padding: '10px 0px 5px 0px',
        marginTop: '10px',
        borderTop: '1px solid var(--in-content-button-background)',
      }}
    >
      {title}
    </h6>
  );
};
