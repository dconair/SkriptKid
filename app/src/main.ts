import { mount } from 'svelte'
import './styles/app.css'
import './styles/script.css'
import App from './ui/App.svelte'

mount(App, { target: document.getElementById('app')! })
