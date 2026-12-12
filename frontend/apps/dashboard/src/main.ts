/* eslint vue/multi-word-component-names: 0 */
import { createApp } from 'vue';
import { createPinia } from 'pinia';
import '@gewis/splash';
import './assets/main.css';
import OpenVue from 'openvue/config';
import Button from 'openvue/button';
import Image from 'openvue/image';
import InputText from 'openvue/inputtext';
import Menubar from 'openvue/menubar';
import Message from 'openvue/message';
import Panel from 'openvue/panel';
import DataTable from 'openvue/datatable';
import DataView from 'openvue/dataview';
import DatePicker from 'openvue/datepicker';
import InputNumber from 'openvue/inputnumber';
import Dialog from 'openvue/dialog';
import Steps from 'openvue/steps';
import 'primeicons/primeicons.css';
import Select from 'openvue/select';
import Checkbox from 'openvue/checkbox';
import InputOtp from 'openvue/inputotp';
import Tabs from 'openvue/tabs';
import TabList from 'openvue/tablist';
import ScrollPanel from 'openvue/scrollpanel';
import FileUpload from 'openvue/fileupload';
import Tooltip from 'openvue/tooltip';
import SelectButton from 'openvue/selectbutton';
import ToastService from 'openvue/toastservice';
import Toast from 'openvue/toast';
import Accordion from 'openvue/accordion';
import Skeleton from 'openvue/skeleton';
import IconField from 'openvue/iconfield';
import InputIcon from 'openvue/inputicon';
import ProgressSpinner from 'openvue/progressspinner';
import ToggleButton from 'openvue/togglebutton';
import ConfirmDialog from 'openvue/confirmdialog';
import ConfirmationService from 'openvue/confirmationservice';
import ToggleSwitch from 'openvue/toggleswitch';
import Divider from 'openvue/divider';
import Column from 'openvue/column';
import Tab from 'openvue/tab';
import TabPanels from 'openvue/tabpanels';
import TabPanel from 'openvue/tabpanel';
import Stepper from 'openvue/stepper';
import Step from 'openvue/step';
import StepList from 'openvue/steplist';
import StepPanels from 'openvue/steppanels';
import StepPanel from 'openvue/steppanel';
import Card from 'openvue/card';
import Badge from 'openvue/badge';
import VirtualScroller from 'openvue/virtualscroller';
import MultiSelect from 'openvue/multiselect';
import ColumnGroup from 'openvue/columngroup';
import Row from 'openvue/row';
import Tag from 'openvue/tag';
import Textarea from 'openvue/textarea';

import { SudososRed } from '@sudosos/themes';

import { AccordionContent, AccordionHeader, AccordionPanel } from 'openvue';
import App from './App.vue';
import router from './router';
import i18n from './utils/i18nUtils';
import beforeLoad from '@/utils/beforeLoadUtil';

const app = createApp(App);

app.use(i18n);
app.use(createPinia());
app.use(OpenVue, {
  theme: {
    preset: SudososRed,
    options: {
      darkModeSelector: '.dark-mode',
      cssLayer: {
        name: 'openvue',
        // First "basic" tailwind stuff, then overwrite that with openvue, then overwrite that with utility classes
        // See: https://tailwindcss.com/docs/preflight & https://openvue.dev/theming/styled
        order: 'theme, base, component, openvue, utilities',
      },
    },
  },
});

app.use(ToastService);
app.use(ConfirmationService);

// eslint-disable-next-line vue/no-reserved-component-names
app.component('Button', Button);
app.component('InputText', InputText);
app.component('ToggleSwitch', ToggleSwitch);
app.component('Menubar', Menubar);
app.component('Message', Message);
app.component('Panel', Panel);
app.component('DataTable', DataTable);
app.component('DataView', DataView);
app.component('InputNumber', InputNumber);
// eslint-disable-next-line vue/no-reserved-component-names
app.component('Image', Image);
// eslint-disable-next-line vue/no-reserved-component-names
app.component('Dialog', Dialog);
// eslint-disable-next-line vue/no-reserved-component-names
app.component('Select', Select);
app.component('Checkbox', Checkbox);
app.component('InputOtp', InputOtp);
app.component('ScrollPanel', ScrollPanel);
app.component('FileUpload', FileUpload);
app.component('Toast', Toast);
app.component('Accordion', Accordion);
app.component('AccordionPanel', AccordionPanel);
app.component('AccordionHeader', AccordionHeader);
app.component('AccordionContent', AccordionContent);
app.component('Skeleton', Skeleton);
app.component('InputIcon', InputIcon);
app.component('IconField', IconField);
app.component('ProgressSpinner', ProgressSpinner);
app.component('SelectButton', SelectButton);
app.directive('tooltip', Tooltip);
app.component('ToggleButton', ToggleButton);
app.component('Steps', Steps);
app.component('DatePicker', DatePicker);
app.component('ConfirmDialog', ConfirmDialog);
app.component('Divider', Divider);
app.component('Column', Column);
app.component('Tabs', Tabs);
app.component('Tab', Tab);
app.component('TabList', TabList);
app.component('TabPanels', TabPanels);
app.component('TabPanel', TabPanel);
app.component('Stepper', Stepper);
app.component('StepList', StepList);
app.component('Step', Step);
app.component('StepPanels', StepPanels);
app.component('StepPanel', StepPanel);
app.component('Card', Card);
app.component('Badge', Badge);
app.component('VirtualScroller', VirtualScroller);
app.component('MultiSelect', MultiSelect);
app.component('ColumnGroup', ColumnGroup);
app.component('Row', Row);
app.component('Tag', Tag);
// eslint-disable-next-line vue/no-reserved-component-names
app.component('Textarea', Textarea);

void beforeLoad().then(() => {
  app.use(router);
  app.mount('#app');
});
