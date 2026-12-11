import criticalSeverityIcon from '../assets/figma/critical-severity.svg';
import highSeverityIcon from '../assets/figma/high-severity.svg';
import mediumSeverityIcon from '../assets/figma/medium-severity.svg';
import lowSeverityIcon from '../assets/figma/low-severity.svg';

const SEVERITY_ICONS = {
  Critical: criticalSeverityIcon,
  High: highSeverityIcon,
  Medium: mediumSeverityIcon,
  Low: lowSeverityIcon,
};

function SeverityIndicator({ severity }) {
  const iconSrc = SEVERITY_ICONS[severity] || lowSeverityIcon;

  return (
    <span className="severity-cell">
      <img
        src={iconSrc}
        alt=""
        width={8}
        height={8}
        className="severity-icon"
        aria-hidden="true"
      />
      <span>{severity}</span>
    </span>
  );
}

export default SeverityIndicator;
